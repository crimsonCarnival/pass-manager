use rusqlite::{params, Connection};
use uuid::Uuid;

use crate::crypto::{aead, kdf};
use crate::health::HealthInput;
use crate::totp::{self, Algorithm, TotpCode};
use crate::vault::model::{
    BreachStatusEntry, CreditCardInput, CreditCardSecrets, CreditCardSummary, CustomFieldEntry,
    CustomFieldInput, ItemDetail, ItemInput, ItemSummary, NewItemInput, PasswordHistoryEntry, TotpInput,
};

use super::error::VaultError;

const CANARY_PLAINTEXT: &[u8] = b"myPsswds-vault-ok";

pub fn create_vault_meta(conn: &Connection, password: &str) -> Result<[u8; 32], VaultError> {
    let salt = kdf::generate_salt();
    let key = kdf::derive_key(password, &salt).map_err(|e| VaultError::Crypto(e.to_string()))?;
    let (canary_nonce, canary_ct) =
        aead::encrypt(&key, CANARY_PLAINTEXT).map_err(|e| VaultError::Crypto(e.to_string()))?;

    conn.execute(
        "INSERT INTO vault_meta (id, kdf_salt, argon2_mem_kib, argon2_iterations, argon2_parallelism, canary_nonce, canary_ciphertext)
         VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            salt.to_vec(),
            kdf::ARGON2_MEM_KIB,
            kdf::ARGON2_ITERATIONS,
            kdf::ARGON2_PARALLELISM,
            canary_nonce.to_vec(),
            canary_ct,
        ],
    )?;
    Ok(key)
}

pub fn vault_meta_exists(conn: &Connection) -> Result<bool, VaultError> {
    let count: i64 = conn.query_row("SELECT COUNT(*) FROM vault_meta WHERE id = 1", [], |row| row.get(0))?;
    Ok(count > 0)
}

pub fn verify_password_and_derive_key(conn: &Connection, password: &str) -> Result<[u8; 32], VaultError> {
    let (salt, mem_kib, iterations, parallelism, canary_nonce, canary_ct): (
        Vec<u8>,
        u32,
        u32,
        u32,
        Vec<u8>,
        Vec<u8>,
    ) = conn
        .query_row(
            "SELECT kdf_salt, argon2_mem_kib, argon2_iterations, argon2_parallelism, canary_nonce, canary_ciphertext FROM vault_meta WHERE id = 1",
            [],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                ))
            },
        )
        .map_err(|_| VaultError::NotFound)?;

    let key = kdf::derive_key_with_params(password, &salt, mem_kib, iterations, parallelism)
        .map_err(|e| VaultError::Crypto(e.to_string()))?;
    aead::decrypt(&key, &canary_nonce, &canary_ct).map_err(|_| VaultError::WrongPassword)?;
    Ok(key)
}

fn now_iso() -> String {
    chrono::Utc::now().to_rfc3339()
}

fn encrypt_optional(
    key: &[u8; 32],
    value: &Option<String>,
) -> Result<(Option<Vec<u8>>, Option<Vec<u8>>), VaultError> {
    match value {
        Some(v) if !v.is_empty() => {
            let (nonce, ct) =
                aead::encrypt(key, v.as_bytes()).map_err(|e| VaultError::Crypto(e.to_string()))?;
            Ok((Some(nonce.to_vec()), Some(ct)))
        }
        _ => Ok((None, None)),
    }
}

fn decrypt_optional(
    key: &[u8; 32],
    nonce: &Option<Vec<u8>>,
    ct: &Option<Vec<u8>>,
) -> Result<Option<String>, VaultError> {
    match (nonce, ct) {
        (Some(n), Some(c)) => {
            let bytes = aead::decrypt(key, n, c).map_err(|e| VaultError::Crypto(e.to_string()))?;
            let s = String::from_utf8(bytes).map_err(|e| VaultError::Crypto(e.to_string()))?;
            Ok(Some(s))
        }
        _ => Ok(None),
    }
}

type TotpColumns = (Option<Vec<u8>>, Option<Vec<u8>>, Option<String>, Option<i64>, Option<i64>);

fn encrypt_totp(key: &[u8; 32], totp: &TotpInput) -> Result<TotpColumns, VaultError> {
    let secret_bytes = totp::decode_secret(&totp.secret)?;
    let algorithm = Algorithm::parse(&totp.algorithm)?;
    let (nonce, ct) =
        aead::encrypt(key, &secret_bytes).map_err(|e| VaultError::Crypto(e.to_string()))?;
    Ok((
        Some(nonce.to_vec()),
        Some(ct),
        Some(algorithm.as_str().to_string()),
        Some(totp.digits as i64),
        Some(totp.period as i64),
    ))
}

fn no_totp() -> TotpColumns {
    (None, None, None, None, None)
}

fn fetch_totp_columns(conn: &Connection, id: &str) -> Result<TotpColumns, VaultError> {
    conn.query_row(
        "SELECT totp_secret_nonce, totp_secret_ct, totp_algorithm, totp_digits, totp_period FROM items WHERE id = ?1",
        params![id],
        |row| {
            Ok((
                row.get(0)?,
                row.get(1)?,
                row.get(2)?,
                row.get(3)?,
                row.get(4)?,
            ))
        },
    )
    .map_err(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => VaultError::NotFound,
        other => VaultError::from(other),
    })
}

#[derive(Default)]
struct CreditCardColumns {
    cardholder_nonce: Option<Vec<u8>>,
    cardholder_ct: Option<Vec<u8>>,
    card_number_nonce: Option<Vec<u8>>,
    card_number_ct: Option<Vec<u8>>,
    expiry: Option<String>,
    cvv_nonce: Option<Vec<u8>>,
    cvv_ct: Option<Vec<u8>>,
    pin_nonce: Option<Vec<u8>>,
    pin_ct: Option<Vec<u8>>,
}

fn encrypt_credit_card(key: &[u8; 32], cc: &CreditCardInput) -> Result<CreditCardColumns, VaultError> {
    let (cardholder_nonce, cardholder_ct) = encrypt_optional(key, &cc.cardholder)?;
    let (card_number_nonce, card_number_ct) = encrypt_optional(key, &cc.card_number)?;
    let (cvv_nonce, cvv_ct) = encrypt_optional(key, &cc.cvv)?;
    let (pin_nonce, pin_ct) = encrypt_optional(key, &cc.pin)?;
    Ok(CreditCardColumns {
        cardholder_nonce,
        cardholder_ct,
        card_number_nonce,
        card_number_ct,
        expiry: cc.expiry.clone(),
        cvv_nonce,
        cvv_ct,
        pin_nonce,
        pin_ct,
    })
}

fn fetch_credit_card_columns(conn: &Connection, id: &str) -> Result<CreditCardColumns, VaultError> {
    conn.query_row(
        "SELECT cardholder_nonce, cardholder_ct, card_number_nonce, card_number_ct, expiry, cvv_nonce, cvv_ct, pin_nonce, pin_ct
         FROM items WHERE id = ?1",
        params![id],
        |row| {
            Ok(CreditCardColumns {
                cardholder_nonce: row.get(0)?,
                cardholder_ct: row.get(1)?,
                card_number_nonce: row.get(2)?,
                card_number_ct: row.get(3)?,
                expiry: row.get(4)?,
                cvv_nonce: row.get(5)?,
                cvv_ct: row.get(6)?,
                pin_nonce: row.get(7)?,
                pin_ct: row.get(8)?,
            })
        },
    )
    .map_err(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => VaultError::NotFound,
        other => VaultError::from(other),
    })
}

fn replace_custom_fields(
    conn: &Connection,
    key: &[u8; 32],
    item_id: &str,
    fields: &[CustomFieldInput],
) -> Result<(), VaultError> {
    conn.execute("DELETE FROM custom_fields WHERE item_id = ?1", params![item_id])?;
    for (i, field) in fields.iter().enumerate() {
        let (nonce, ct) = aead::encrypt(key, field.value.as_bytes())
            .map_err(|e| VaultError::Crypto(e.to_string()))?;
        conn.execute(
            "INSERT INTO custom_fields (id, item_id, label, value_nonce, value_ct, hidden, sort_order)
             VALUES (?1,?2,?3,?4,?5,?6,?7)",
            params![
                Uuid::new_v4().to_string(),
                item_id,
                field.label,
                nonce.to_vec(),
                ct,
                field.hidden as i64,
                i as i64
            ],
        )?;
    }
    Ok(())
}

fn list_custom_fields(
    conn: &Connection,
    key: &[u8; 32],
    item_id: &str,
) -> Result<Vec<CustomFieldEntry>, VaultError> {
    let mut stmt = conn.prepare(
        "SELECT id, label, value_nonce, value_ct, hidden FROM custom_fields WHERE item_id = ?1 ORDER BY sort_order",
    )?;
    let rows = stmt.query_map(params![item_id], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, Vec<u8>>(2)?,
            row.get::<_, Vec<u8>>(3)?,
            row.get::<_, i64>(4)?,
        ))
    })?;

    rows.map(|r| {
        let (id, label, nonce, ct, hidden) = r?;
        let bytes = aead::decrypt(key, &nonce, &ct).map_err(|e| VaultError::Crypto(e.to_string()))?;
        let value = String::from_utf8(bytes).map_err(|e| VaultError::Crypto(e.to_string()))?;
        Ok(CustomFieldEntry { id, label, value, hidden: hidden != 0 })
    })
    .collect::<Result<Vec<_>, VaultError>>()
}

fn fetch_item_summary(conn: &Connection, id: &str) -> Result<ItemSummary, VaultError> {
    conn.query_row(
        "SELECT id, title, website, category, tags, favorite, created_at, modified_at, item_type FROM items WHERE id = ?1",
        params![id],
        |row| {
            let tags_json: String = row.get(4)?;
            Ok(ItemSummary {
                id: row.get(0)?,
                title: row.get(1)?,
                website: row.get(2)?,
                category: row.get(3)?,
                tags: serde_json::from_str(&tags_json).unwrap_or_default(),
                favorite: row.get::<_, i64>(5)? != 0,
                created_at: row.get(6)?,
                modified_at: row.get(7)?,
                item_type: row.get(8)?,
            })
        },
    )
    .map_err(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => VaultError::NotFound,
        other => VaultError::from(other),
    })
}

pub fn insert_item(
    conn: &Connection,
    key: &[u8; 32],
    input: &NewItemInput,
) -> Result<ItemSummary, VaultError> {
    let id = Uuid::new_v4().to_string();
    let now = now_iso();

    let (username_nonce, username_ct) = encrypt_optional(key, &input.username)?;
    let (email_nonce, email_ct) = encrypt_optional(key, &input.email)?;
    let (notes_nonce, notes_ct) = encrypt_optional(key, &input.notes)?;
    let (password_nonce, password_ct) =
        aead::encrypt(key, input.password.as_bytes()).map_err(|e| VaultError::Crypto(e.to_string()))?;
    let tags_json = serde_json::to_string(&input.tags).map_err(|e| VaultError::Crypto(e.to_string()))?;
    let (totp_secret_nonce, totp_secret_ct, totp_algorithm, totp_digits, totp_period) = match &input.totp {
        Some(t) => encrypt_totp(key, t)?,
        None => no_totp(),
    };
    let cc = match &input.credit_card {
        Some(c) => encrypt_credit_card(key, c)?,
        None => CreditCardColumns::default(),
    };

    conn.execute(
        "INSERT INTO items (id, title, website, category, tags, favorite, created_at, modified_at, password_changed_at,
         username_nonce, username_ct, email_nonce, email_ct, password_nonce, password_ct, notes_nonce, notes_ct,
         totp_secret_nonce, totp_secret_ct, totp_algorithm, totp_digits, totp_period, item_type,
         cardholder_nonce, cardholder_ct, card_number_nonce, card_number_ct, expiry, cvv_nonce, cvv_ct, pin_nonce, pin_ct)
         VALUES (?1,?2,?3,?4,?5,0,?6,?6,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,
                 ?21,?22,?23,?24,?25,?26,?27,?28,?29)",
        params![
            id,
            input.title,
            input.website,
            input.category,
            tags_json,
            now,
            username_nonce,
            username_ct,
            email_nonce,
            email_ct,
            password_nonce.to_vec(),
            password_ct,
            notes_nonce,
            notes_ct,
            totp_secret_nonce,
            totp_secret_ct,
            totp_algorithm,
            totp_digits,
            totp_period,
            input.item_type,
            cc.cardholder_nonce,
            cc.cardholder_ct,
            cc.card_number_nonce,
            cc.card_number_ct,
            cc.expiry,
            cc.cvv_nonce,
            cc.cvv_ct,
            cc.pin_nonce,
            cc.pin_ct,
        ],
    )?;

    replace_custom_fields(conn, key, &id, &input.custom_fields)?;

    fetch_item_summary(conn, &id)
}

pub fn list_item_summaries(conn: &Connection) -> Result<Vec<ItemSummary>, VaultError> {
    let mut stmt = conn.prepare(
        "SELECT id, title, website, category, tags, favorite, created_at, modified_at, item_type FROM items ORDER BY title COLLATE NOCASE",
    )?;
    let rows = stmt.query_map([], |row| {
        let tags_json: String = row.get(4)?;
        Ok(ItemSummary {
            id: row.get(0)?,
            title: row.get(1)?,
            website: row.get(2)?,
            category: row.get(3)?,
            tags: serde_json::from_str(&tags_json).unwrap_or_default(),
            favorite: row.get::<_, i64>(5)? != 0,
            created_at: row.get(6)?,
            modified_at: row.get(7)?,
            item_type: row.get(8)?,
        })
    })?;
    rows.collect::<Result<Vec<_>, _>>().map_err(VaultError::from)
}

pub fn get_item_detail(conn: &Connection, key: &[u8; 32], id: &str) -> Result<ItemDetail, VaultError> {
    let row = conn
        .query_row(
            "SELECT id, title, website, category, tags, favorite, created_at, modified_at,
                    username_nonce, username_ct, email_nonce, email_ct, notes_nonce, notes_ct,
                    totp_secret_nonce, item_type, cardholder_nonce, cardholder_ct, expiry
             FROM items WHERE id = ?1",
            params![id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, Option<String>>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, i64>(5)?,
                    row.get::<_, String>(6)?,
                    row.get::<_, String>(7)?,
                    row.get::<_, Option<Vec<u8>>>(8)?,
                    row.get::<_, Option<Vec<u8>>>(9)?,
                    row.get::<_, Option<Vec<u8>>>(10)?,
                    row.get::<_, Option<Vec<u8>>>(11)?,
                    row.get::<_, Option<Vec<u8>>>(12)?,
                    row.get::<_, Option<Vec<u8>>>(13)?,
                    row.get::<_, Option<Vec<u8>>>(14)?,
                    row.get::<_, String>(15)?,
                    row.get::<_, Option<Vec<u8>>>(16)?,
                    row.get::<_, Option<Vec<u8>>>(17)?,
                    row.get::<_, Option<String>>(18)?,
                ))
            },
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => VaultError::NotFound,
            other => VaultError::from(other),
        })?;

    let (
        id,
        title,
        website,
        category,
        tags_json,
        favorite,
        created_at,
        modified_at,
        username_nonce,
        username_ct,
        email_nonce,
        email_ct,
        notes_nonce,
        notes_ct,
        totp_secret_nonce,
        item_type,
        cardholder_nonce,
        cardholder_ct,
        expiry,
    ) = row;

    let credit_card = if item_type == "credit_card" {
        Some(CreditCardSummary {
            cardholder: decrypt_optional(key, &cardholder_nonce, &cardholder_ct)?,
            expiry,
        })
    } else {
        None
    };

    Ok(ItemDetail {
        id: id.clone(),
        title,
        website,
        category,
        tags: serde_json::from_str(&tags_json).unwrap_or_default(),
        favorite: favorite != 0,
        created_at,
        modified_at,
        username: decrypt_optional(key, &username_nonce, &username_ct)?,
        email: decrypt_optional(key, &email_nonce, &email_ct)?,
        notes: decrypt_optional(key, &notes_nonce, &notes_ct)?,
        has_totp: totp_secret_nonce.is_some(),
        item_type,
        credit_card,
        custom_fields: list_custom_fields(conn, key, &id)?,
    })
}

pub fn reveal_password(conn: &Connection, key: &[u8; 32], id: &str) -> Result<String, VaultError> {
    let (nonce, ct): (Vec<u8>, Vec<u8>) = conn
        .query_row(
            "SELECT password_nonce, password_ct FROM items WHERE id = ?1",
            params![id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => VaultError::NotFound,
            other => VaultError::from(other),
        })?;

    let bytes = aead::decrypt(key, &nonce, &ct).map_err(|e| VaultError::Crypto(e.to_string()))?;
    String::from_utf8(bytes).map_err(|e| VaultError::Crypto(e.to_string()))
}

fn fetch_password_ciphertext(
    conn: &Connection,
    id: &str,
) -> Result<Option<(Vec<u8>, Vec<u8>)>, VaultError> {
    conn.query_row(
        "SELECT password_nonce, password_ct FROM items WHERE id = ?1",
        params![id],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )
    .map(Some)
    .or_else(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => Ok(None),
        other => Err(VaultError::from(other)),
    })
}

pub fn list_password_history(
    conn: &Connection,
    item_id: &str,
) -> Result<Vec<PasswordHistoryEntry>, VaultError> {
    let mut stmt = conn.prepare(
        "SELECT id, changed_at FROM password_history WHERE item_id = ?1 ORDER BY changed_at DESC",
    )?;
    let rows = stmt.query_map(params![item_id], |row| {
        Ok(PasswordHistoryEntry {
            id: row.get(0)?,
            changed_at: row.get(1)?,
        })
    })?;
    rows.collect::<Result<Vec<_>, _>>().map_err(VaultError::from)
}

pub fn reveal_history_password(
    conn: &Connection,
    key: &[u8; 32],
    history_id: &str,
) -> Result<String, VaultError> {
    let (nonce, ct): (Vec<u8>, Vec<u8>) = conn
        .query_row(
            "SELECT password_nonce, password_ct FROM password_history WHERE id = ?1",
            params![history_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => VaultError::NotFound,
            other => VaultError::from(other),
        })?;

    let bytes = aead::decrypt(key, &nonce, &ct).map_err(|e| VaultError::Crypto(e.to_string()))?;
    String::from_utf8(bytes).map_err(|e| VaultError::Crypto(e.to_string()))
}

pub fn update_item(
    conn: &Connection,
    key: &[u8; 32],
    id: &str,
    input: &ItemInput,
) -> Result<ItemSummary, VaultError> {
    let now = now_iso();
    let (username_nonce, username_ct) = encrypt_optional(key, &input.username)?;
    let (email_nonce, email_ct) = encrypt_optional(key, &input.email)?;
    let (notes_nonce, notes_ct) = encrypt_optional(key, &input.notes)?;
    let tags_json = serde_json::to_string(&input.tags).map_err(|e| VaultError::Crypto(e.to_string()))?;
    let (totp_secret_nonce, totp_secret_ct, totp_algorithm, totp_digits, totp_period) =
        if input.remove_totp {
            no_totp()
        } else {
            match &input.totp {
                Some(t) => encrypt_totp(key, t)?,
                None => fetch_totp_columns(conn, id)?,
            }
        };
    let cc = match &input.credit_card {
        Some(c) => encrypt_credit_card(key, c)?,
        None => fetch_credit_card_columns(conn, id)?,
    };

    let changed = match &input.password {
        Some(password) => {
            let current = reveal_password(conn, key, id).ok();
            let password_changed = current.as_deref() != Some(password.as_str());
            if password_changed {
                if let Some((old_nonce, old_ct)) = fetch_password_ciphertext(conn, id)? {
                    conn.execute(
                        "INSERT INTO password_history (id, item_id, password_nonce, password_ct, changed_at)
                         VALUES (?1,?2,?3,?4,?5)",
                        params![Uuid::new_v4().to_string(), id, old_nonce, old_ct, now],
                    )?;
                }
            }
            let password_changed_at: String = if password_changed {
                now.clone()
            } else {
                conn.query_row(
                    "SELECT password_changed_at FROM items WHERE id = ?1",
                    params![id],
                    |row| row.get(0),
                )
                .unwrap_or_else(|_| now.clone())
            };
            let (password_nonce, password_ct) = aead::encrypt(key, password.as_bytes())
                .map_err(|e| VaultError::Crypto(e.to_string()))?;
            conn.execute(
                "UPDATE items SET title=?1, website=?2, category=?3, tags=?4, favorite=?5, modified_at=?6, password_changed_at=?7,
                 username_nonce=?8, username_ct=?9, email_nonce=?10, email_ct=?11,
                 password_nonce=?12, password_ct=?13, notes_nonce=?14, notes_ct=?15,
                 totp_secret_nonce=?16, totp_secret_ct=?17, totp_algorithm=?18, totp_digits=?19, totp_period=?20,
                 cardholder_nonce=?21, cardholder_ct=?22, card_number_nonce=?23, card_number_ct=?24,
                 expiry=?25, cvv_nonce=?26, cvv_ct=?27, pin_nonce=?28, pin_ct=?29
                 WHERE id=?30",
                params![
                    input.title,
                    input.website,
                    input.category,
                    tags_json,
                    input.favorite as i64,
                    now,
                    password_changed_at,
                    username_nonce,
                    username_ct,
                    email_nonce,
                    email_ct,
                    password_nonce.to_vec(),
                    password_ct,
                    notes_nonce,
                    notes_ct,
                    totp_secret_nonce,
                    totp_secret_ct,
                    totp_algorithm,
                    totp_digits,
                    totp_period,
                    cc.cardholder_nonce,
                    cc.cardholder_ct,
                    cc.card_number_nonce,
                    cc.card_number_ct,
                    cc.expiry,
                    cc.cvv_nonce,
                    cc.cvv_ct,
                    cc.pin_nonce,
                    cc.pin_ct,
                    id
                ],
            )?
        }
        None => conn.execute(
            "UPDATE items SET title=?1, website=?2, category=?3, tags=?4, favorite=?5, modified_at=?6,
             username_nonce=?7, username_ct=?8, email_nonce=?9, email_ct=?10,
             notes_nonce=?11, notes_ct=?12,
             totp_secret_nonce=?13, totp_secret_ct=?14, totp_algorithm=?15, totp_digits=?16, totp_period=?17,
             cardholder_nonce=?18, cardholder_ct=?19, card_number_nonce=?20, card_number_ct=?21,
             expiry=?22, cvv_nonce=?23, cvv_ct=?24, pin_nonce=?25, pin_ct=?26
             WHERE id=?27",
            params![
                input.title,
                input.website,
                input.category,
                tags_json,
                input.favorite as i64,
                now,
                username_nonce,
                username_ct,
                email_nonce,
                email_ct,
                notes_nonce,
                notes_ct,
                totp_secret_nonce,
                totp_secret_ct,
                totp_algorithm,
                totp_digits,
                totp_period,
                cc.cardholder_nonce,
                cc.cardholder_ct,
                cc.card_number_nonce,
                cc.card_number_ct,
                cc.expiry,
                cc.cvv_nonce,
                cc.cvv_ct,
                cc.pin_nonce,
                cc.pin_ct,
                id
            ],
        )?,
    };

    if changed == 0 {
        return Err(VaultError::NotFound);
    }
    replace_custom_fields(conn, key, id, &input.custom_fields)?;
    fetch_item_summary(conn, id)
}

/// Empty query is the cheap path (`list_item_summaries`, no decryption).
/// Non-empty decrypts every item's username/email/notes/cardholder plus its
/// custom field labels/values and matches case-insensitively, unioned with
/// the already-plaintext title/website/tags. Vaults here are small enough
/// (dozens–hundreds of items) that this is cheap — Argon2 already happened
/// once at unlock; XChaCha20 decrypt is microseconds per field.
pub fn search_items(conn: &Connection, key: &[u8; 32], query: &str) -> Result<Vec<ItemSummary>, VaultError> {
    if query.trim().is_empty() {
        return list_item_summaries(conn);
    }
    let needle = query.trim().to_lowercase();

    let mut stmt = conn.prepare(
        "SELECT id, title, website, category, tags, favorite, created_at, modified_at, item_type,
                username_nonce, username_ct, email_nonce, email_ct, notes_nonce, notes_ct,
                cardholder_nonce, cardholder_ct
         FROM items ORDER BY title COLLATE NOCASE",
    )?;
    let rows = stmt.query_map([], |row| {
        let tags_json: String = row.get(4)?;
        Ok((
            ItemSummary {
                id: row.get(0)?,
                title: row.get(1)?,
                website: row.get(2)?,
                category: row.get(3)?,
                tags: serde_json::from_str(&tags_json).unwrap_or_default(),
                favorite: row.get::<_, i64>(5)? != 0,
                created_at: row.get(6)?,
                modified_at: row.get(7)?,
                item_type: row.get(8)?,
            },
            row.get::<_, Option<Vec<u8>>>(9)?,
            row.get::<_, Option<Vec<u8>>>(10)?,
            row.get::<_, Option<Vec<u8>>>(11)?,
            row.get::<_, Option<Vec<u8>>>(12)?,
            row.get::<_, Option<Vec<u8>>>(13)?,
            row.get::<_, Option<Vec<u8>>>(14)?,
            row.get::<_, Option<Vec<u8>>>(15)?,
            row.get::<_, Option<Vec<u8>>>(16)?,
        ))
    })?;

    let mut matches = Vec::new();
    for row in rows {
        let (
            summary,
            username_nonce,
            username_ct,
            email_nonce,
            email_ct,
            notes_nonce,
            notes_ct,
            cardholder_nonce,
            cardholder_ct,
        ) = row?;

        let plaintext_hit = summary.title.to_lowercase().contains(&needle)
            || summary.website.as_deref().unwrap_or("").to_lowercase().contains(&needle)
            || summary.tags.iter().any(|t| t.to_lowercase().contains(&needle));

        let hit = plaintext_hit || {
            let username = decrypt_optional(key, &username_nonce, &username_ct)?;
            let email = decrypt_optional(key, &email_nonce, &email_ct)?;
            let notes = decrypt_optional(key, &notes_nonce, &notes_ct)?;
            let cardholder = decrypt_optional(key, &cardholder_nonce, &cardholder_ct)?;
            let custom_fields = list_custom_fields(conn, key, &summary.id)?;

            [username, email, notes, cardholder]
                .into_iter()
                .flatten()
                .any(|v| v.to_lowercase().contains(&needle))
                || custom_fields.iter().any(|f| {
                    f.label.to_lowercase().contains(&needle) || f.value.to_lowercase().contains(&needle)
                })
        };

        if hit {
            matches.push(summary);
        }
    }

    Ok(matches)
}

pub fn reveal_credit_card(conn: &Connection, key: &[u8; 32], id: &str) -> Result<CreditCardSecrets, VaultError> {
    let cc = fetch_credit_card_columns(conn, id)?;
    Ok(CreditCardSecrets {
        card_number: decrypt_optional(key, &cc.card_number_nonce, &cc.card_number_ct)?,
        cvv: decrypt_optional(key, &cc.cvv_nonce, &cc.cvv_ct)?,
        pin: decrypt_optional(key, &cc.pin_nonce, &cc.pin_ct)?,
    })
}

pub fn get_totp_code(conn: &Connection, key: &[u8; 32], id: &str) -> Result<TotpCode, VaultError> {
    let (nonce, ct, algorithm, digits, period) = fetch_totp_columns(conn, id)?;
    let (nonce, ct, algorithm, digits, period) = match (nonce, ct, algorithm, digits, period) {
        (Some(n), Some(c), Some(a), Some(d), Some(p)) => (n, c, a, d, p),
        _ => return Err(VaultError::NotFound),
    };

    let secret = aead::decrypt(key, &nonce, &ct).map_err(|e| VaultError::Crypto(e.to_string()))?;
    let algo = Algorithm::parse(&algorithm)?;
    Ok(totp::code_for_now(&secret, algo, digits as u32, period as u32))
}

pub fn reveal_totp_secret(conn: &Connection, key: &[u8; 32], id: &str) -> Result<String, VaultError> {
    let (nonce, ct, ..) = fetch_totp_columns(conn, id)?;
    let (nonce, ct) = match (nonce, ct) {
        (Some(n), Some(c)) => (n, c),
        _ => return Err(VaultError::NotFound),
    };

    let secret = aead::decrypt(key, &nonce, &ct).map_err(|e| VaultError::Crypto(e.to_string()))?;
    Ok(data_encoding::BASE32.encode(&secret).trim_end_matches('=').to_string())
}

pub fn delete_item(conn: &Connection, id: &str) -> Result<(), VaultError> {
    let changed = conn.execute("DELETE FROM items WHERE id = ?1", params![id])?;
    if changed == 0 {
        return Err(VaultError::NotFound);
    }
    Ok(())
}

pub fn list_health_inputs(conn: &Connection, key: &[u8; 32]) -> Result<Vec<HealthInput>, VaultError> {
    let mut stmt = conn.prepare(
        "SELECT id, title, password_nonce, password_ct, password_changed_at FROM items",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, Vec<u8>>(2)?,
            row.get::<_, Vec<u8>>(3)?,
            row.get::<_, String>(4)?,
        ))
    })?;

    rows.map(|r| {
        let (item_id, title, nonce, ct, password_changed_at) = r?;
        let bytes = aead::decrypt(key, &nonce, &ct).map_err(|e| VaultError::Crypto(e.to_string()))?;
        let password = String::from_utf8(bytes).map_err(|e| VaultError::Crypto(e.to_string()))?;
        Ok(HealthInput {
            item_id,
            title,
            password,
            password_changed_at,
        })
    })
    .collect::<Result<Vec<_>, VaultError>>()
}

pub fn list_breach_status(conn: &Connection) -> Result<Vec<BreachStatusEntry>, VaultError> {
    let mut stmt = conn.prepare("SELECT item_id, breached, checked_at FROM breach_status")?;
    let rows = stmt.query_map([], |row| {
        Ok(BreachStatusEntry {
            item_id: row.get(0)?,
            breached: row.get::<_, i64>(1)? != 0,
            checked_at: row.get(2)?,
        })
    })?;
    rows.collect::<Result<Vec<_>, _>>().map_err(VaultError::from)
}

pub fn upsert_breach_status(
    conn: &Connection,
    item_id: &str,
    breached: bool,
    checked_at: &str,
) -> Result<(), VaultError> {
    conn.execute(
        "INSERT INTO breach_status (item_id, breached, checked_at) VALUES (?1,?2,?3)
         ON CONFLICT(item_id) DO UPDATE SET breached = excluded.breached, checked_at = excluded.checked_at",
        params![item_id, breached as i64, checked_at],
    )?;
    Ok(())
}

pub fn list_export_items(
    conn: &Connection,
    key: &[u8; 32],
) -> Result<Vec<crate::importexport::ExportItem>, VaultError> {
    let mut stmt = conn.prepare(
        "SELECT id, title, website, category, tags, username_nonce, username_ct, email_nonce, email_ct,
                password_nonce, password_ct, notes_nonce, notes_ct,
                totp_secret_nonce, totp_secret_ct, totp_algorithm, totp_digits, totp_period,
                item_type, cardholder_nonce, cardholder_ct, card_number_nonce, card_number_ct,
                expiry, cvv_nonce, cvv_ct, pin_nonce, pin_ct
         FROM items",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, Option<String>>(2)?,
            row.get::<_, String>(3)?,
            row.get::<_, String>(4)?,
            row.get::<_, Option<Vec<u8>>>(5)?,
            row.get::<_, Option<Vec<u8>>>(6)?,
            row.get::<_, Option<Vec<u8>>>(7)?,
            row.get::<_, Option<Vec<u8>>>(8)?,
            row.get::<_, Vec<u8>>(9)?,
            row.get::<_, Vec<u8>>(10)?,
            row.get::<_, Option<Vec<u8>>>(11)?,
            row.get::<_, Option<Vec<u8>>>(12)?,
            row.get::<_, Option<Vec<u8>>>(13)?,
            row.get::<_, Option<Vec<u8>>>(14)?,
            row.get::<_, Option<String>>(15)?,
            row.get::<_, Option<i64>>(16)?,
            row.get::<_, Option<i64>>(17)?,
            row.get::<_, String>(18)?,
            row.get::<_, Option<Vec<u8>>>(19)?,
            row.get::<_, Option<Vec<u8>>>(20)?,
            row.get::<_, Option<Vec<u8>>>(21)?,
            row.get::<_, Option<Vec<u8>>>(22)?,
            row.get::<_, Option<String>>(23)?,
            row.get::<_, Option<Vec<u8>>>(24)?,
            row.get::<_, Option<Vec<u8>>>(25)?,
            row.get::<_, Option<Vec<u8>>>(26)?,
            row.get::<_, Option<Vec<u8>>>(27)?,
        ))
    })?;

    rows.map(|r| {
        let (
            id,
            title,
            website,
            category,
            tags_json,
            username_nonce,
            username_ct,
            email_nonce,
            email_ct,
            password_nonce,
            password_ct,
            notes_nonce,
            notes_ct,
            totp_secret_nonce,
            totp_secret_ct,
            totp_algorithm,
            totp_digits,
            totp_period,
            item_type,
            cardholder_nonce,
            cardholder_ct,
            card_number_nonce,
            card_number_ct,
            expiry,
            cvv_nonce,
            cvv_ct,
            pin_nonce,
            pin_ct,
        ) = r?;

        let password_bytes = aead::decrypt(key, &password_nonce, &password_ct)
            .map_err(|e| VaultError::Crypto(e.to_string()))?;
        let password = String::from_utf8(password_bytes).map_err(|e| VaultError::Crypto(e.to_string()))?;

        let totp_secret = match (&totp_secret_nonce, &totp_secret_ct) {
            (Some(n), Some(c)) => {
                let bytes = aead::decrypt(key, n, c).map_err(|e| VaultError::Crypto(e.to_string()))?;
                Some(data_encoding::BASE32.encode(&bytes).trim_end_matches('=').to_string())
            }
            _ => None,
        };

        let credit_card = if item_type == "credit_card" {
            Some(crate::importexport::ExportCreditCard {
                cardholder: decrypt_optional(key, &cardholder_nonce, &cardholder_ct)?,
                card_number: decrypt_optional(key, &card_number_nonce, &card_number_ct)?,
                expiry,
                cvv: decrypt_optional(key, &cvv_nonce, &cvv_ct)?,
                pin: decrypt_optional(key, &pin_nonce, &pin_ct)?,
            })
        } else {
            None
        };

        let custom_fields = list_custom_fields(conn, key, &id)?
            .into_iter()
            .map(|f| crate::importexport::ExportCustomField {
                label: f.label,
                value: f.value,
                hidden: f.hidden,
            })
            .collect();

        Ok(crate::importexport::ExportItem {
            title,
            website,
            category,
            tags: serde_json::from_str(&tags_json).unwrap_or_default(),
            username: decrypt_optional(key, &username_nonce, &username_ct)?,
            email: decrypt_optional(key, &email_nonce, &email_ct)?,
            password,
            notes: decrypt_optional(key, &notes_nonce, &notes_ct)?,
            totp_secret,
            totp_algorithm,
            totp_digits: totp_digits.map(|d| d as u32),
            totp_period: totp_period.map(|p| p as u32),
            item_type,
            credit_card,
            custom_fields,
        })
    })
    .collect::<Result<Vec<_>, VaultError>>()
}

pub fn toggle_favorite(conn: &Connection, id: &str) -> Result<ItemSummary, VaultError> {
    let now = now_iso();
    let changed = conn.execute(
        "UPDATE items SET favorite = NOT favorite, modified_at = ?1 WHERE id = ?2",
        params![now, id],
    )?;
    if changed == 0 {
        return Err(VaultError::NotFound);
    }
    fetch_item_summary(conn, id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vault::schema::initialize_schema;

    fn setup() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema(&conn).unwrap();
        conn
    }

    #[test]
    fn create_then_verify_with_correct_password_succeeds() {
        let conn = setup();
        create_vault_meta(&conn, "correct horse battery staple").unwrap();
        let result = verify_password_and_derive_key(&conn, "correct horse battery staple");
        assert!(result.is_ok());
    }

    #[test]
    fn verify_with_wrong_password_fails() {
        let conn = setup();
        create_vault_meta(&conn, "correct horse battery staple").unwrap();
        let result = verify_password_and_derive_key(&conn, "wrong password");
        assert!(matches!(result, Err(VaultError::WrongPassword)));
    }

    #[test]
    fn vault_meta_exists_reflects_state() {
        let conn = setup();
        assert!(!vault_meta_exists(&conn).unwrap());
        create_vault_meta(&conn, "pw").unwrap();
        assert!(vault_meta_exists(&conn).unwrap());
    }

    #[test]
    fn verify_before_creation_returns_not_found() {
        let conn = setup();
        let result = verify_password_and_derive_key(&conn, "anything");
        assert!(matches!(result, Err(VaultError::NotFound)));
    }
}

#[cfg(test)]
mod item_tests {
    use super::*;
    use crate::vault::schema::initialize_schema;

    fn setup_with_key() -> (Connection, [u8; 32]) {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        initialize_schema(&conn).unwrap();
        let key = create_vault_meta(&conn, "test-master-password").unwrap();
        (conn, key)
    }

    fn sample_input() -> NewItemInput {
        NewItemInput {
            title: "GitHub".into(),
            website: Some("github.com".into()),
            category: "Work".into(),
            tags: vec!["dev".into(), "2fa".into()],
            username: Some("gburpy".into()),
            email: Some("gburpy@gmail.com".into()),
            password: "correct-horse-battery-staple".into(),
            notes: Some("recovery codes in 1Password".into()),
            totp: None,
            item_type: "login".into(),
            credit_card: None,
            custom_fields: Vec::new(),
        }
    }

    fn sample_totp_input() -> TotpInput {
        TotpInput {
            secret: "JBSWY3DPEHPK3PXP".into(),
            algorithm: "SHA1".into(),
            digits: 6,
            period: 30,
        }
    }

    fn sample_credit_card_input() -> CreditCardInput {
        CreditCardInput {
            cardholder: Some("Jane Doe".into()),
            card_number: Some("4111111111111111".into()),
            expiry: Some("12/28".into()),
            cvv: Some("123".into()),
            pin: Some("4321".into()),
        }
    }

    #[test]
    fn insert_then_list_returns_plaintext_fields_only() {
        let (conn, key) = setup_with_key();
        insert_item(&conn, &key, &sample_input()).unwrap();
        let items = list_item_summaries(&conn).unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].title, "GitHub");
        assert_eq!(items[0].website.as_deref(), Some("github.com"));
        assert_eq!(items[0].tags, vec!["dev".to_string(), "2fa".to_string()]);
    }

    #[test]
    fn insert_generates_a_unique_id_and_timestamps() {
        let (conn, key) = setup_with_key();
        let a = insert_item(&conn, &key, &sample_input()).unwrap();
        let b = insert_item(&conn, &key, &sample_input()).unwrap();
        assert_ne!(a.id, b.id);
        assert!(!a.created_at.is_empty());
    }

    #[test]
    fn get_item_detail_decrypts_username_email_notes() {
        let (conn, key) = setup_with_key();
        let summary = insert_item(&conn, &key, &sample_input()).unwrap();
        let detail = get_item_detail(&conn, &key, &summary.id).unwrap();
        assert_eq!(detail.username.as_deref(), Some("gburpy"));
        assert_eq!(detail.email.as_deref(), Some("gburpy@gmail.com"));
        assert_eq!(detail.notes.as_deref(), Some("recovery codes in 1Password"));
    }

    #[test]
    fn get_item_detail_for_missing_id_returns_not_found() {
        let (conn, _key) = setup_with_key();
        let result = get_item_detail(&conn, &_key, "does-not-exist");
        assert!(matches!(result, Err(VaultError::NotFound)));
    }

    #[test]
    fn reveal_password_decrypts_correctly() {
        let (conn, key) = setup_with_key();
        let summary = insert_item(&conn, &key, &sample_input()).unwrap();
        let pw = reveal_password(&conn, &key, &summary.id).unwrap();
        assert_eq!(pw, "correct-horse-battery-staple");
    }

    #[test]
    fn raw_database_bytes_do_not_contain_plaintext_password() {
        let (conn, key) = setup_with_key();
        insert_item(&conn, &key, &sample_input()).unwrap();
        let ct: Vec<u8> = conn
            .query_row("SELECT password_ct FROM items LIMIT 1", [], |row| row.get(0))
            .unwrap();
        let needle = b"correct-horse-battery-staple";
        assert!(!ct.windows(needle.len()).any(|w| w == needle));
    }

    fn sample_update(password: Option<&str>) -> ItemInput {
        ItemInput {
            title: "GitHub Updated".into(),
            website: Some("github.com".into()),
            category: "Work".into(),
            tags: vec!["dev".into()],
            favorite: true,
            username: Some("gburpy".into()),
            email: None,
            password: password.map(|p| p.to_string()),
            notes: None,
            credit_card: None,
            custom_fields: Vec::new(),
            totp: None,
            remove_totp: false,
        }
    }

    #[test]
    fn update_item_without_password_keeps_existing_password() {
        let (conn, key) = setup_with_key();
        let summary = insert_item(&conn, &key, &sample_input()).unwrap();
        update_item(&conn, &key, &summary.id, &sample_update(None)).unwrap();

        let pw = reveal_password(&conn, &key, &summary.id).unwrap();
        assert_eq!(pw, "correct-horse-battery-staple");

        let detail = get_item_detail(&conn, &key, &summary.id).unwrap();
        assert_eq!(detail.title, "GitHub Updated");
        assert!(detail.favorite);
    }

    #[test]
    fn update_item_with_password_changes_it() {
        let (conn, key) = setup_with_key();
        let summary = insert_item(&conn, &key, &sample_input()).unwrap();
        update_item(&conn, &key, &summary.id, &sample_update(Some("new-password"))).unwrap();

        let pw = reveal_password(&conn, &key, &summary.id).unwrap();
        assert_eq!(pw, "new-password");
    }

    #[test]
    fn update_missing_item_returns_not_found() {
        let (conn, key) = setup_with_key();
        let result = update_item(&conn, &key, "does-not-exist", &sample_update(None));
        assert!(matches!(result, Err(VaultError::NotFound)));
    }

    #[test]
    fn delete_item_removes_it() {
        let (conn, key) = setup_with_key();
        let summary = insert_item(&conn, &key, &sample_input()).unwrap();
        delete_item(&conn, &summary.id).unwrap();
        assert!(list_item_summaries(&conn).unwrap().is_empty());
    }

    #[test]
    fn delete_missing_item_returns_not_found() {
        let (conn, _key) = setup_with_key();
        let result = delete_item(&conn, "does-not-exist");
        assert!(matches!(result, Err(VaultError::NotFound)));
    }

    #[test]
    fn changing_password_records_old_one_in_history() {
        let (conn, key) = setup_with_key();
        let summary = insert_item(&conn, &key, &sample_input()).unwrap();
        update_item(&conn, &key, &summary.id, &sample_update(Some("new-password"))).unwrap();

        let history = list_password_history(&conn, &summary.id).unwrap();
        assert_eq!(history.len(), 1);
        let old_pw = reveal_history_password(&conn, &key, &history[0].id).unwrap();
        assert_eq!(old_pw, "correct-horse-battery-staple");
    }

    #[test]
    fn updating_without_changing_password_does_not_grow_history() {
        let (conn, key) = setup_with_key();
        let summary = insert_item(&conn, &key, &sample_input()).unwrap();
        update_item(
            &conn,
            &key,
            &summary.id,
            &sample_update(Some("correct-horse-battery-staple")),
        )
        .unwrap();

        assert!(list_password_history(&conn, &summary.id).unwrap().is_empty());
    }

    #[test]
    fn creating_an_item_does_not_write_history() {
        let (conn, key) = setup_with_key();
        let summary = insert_item(&conn, &key, &sample_input()).unwrap();
        assert!(list_password_history(&conn, &summary.id).unwrap().is_empty());
    }

    #[test]
    fn deleting_an_item_cascades_to_its_password_history() {
        let (conn, key) = setup_with_key();
        let summary = insert_item(&conn, &key, &sample_input()).unwrap();
        update_item(&conn, &key, &summary.id, &sample_update(Some("new-password"))).unwrap();
        assert_eq!(list_password_history(&conn, &summary.id).unwrap().len(), 1);

        delete_item(&conn, &summary.id).unwrap();

        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM password_history", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn changing_password_bumps_password_changed_at() {
        let (conn, key) = setup_with_key();
        let summary = insert_item(&conn, &key, &sample_input()).unwrap();
        let before: String = conn
            .query_row(
                "SELECT password_changed_at FROM items WHERE id = ?1",
                params![summary.id],
                |r| r.get(0),
            )
            .unwrap();

        std::thread::sleep(std::time::Duration::from_millis(5));
        update_item(&conn, &key, &summary.id, &sample_update(Some("new-password"))).unwrap();

        let after: String = conn
            .query_row(
                "SELECT password_changed_at FROM items WHERE id = ?1",
                params![summary.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_ne!(before, after);
    }

    #[test]
    fn editing_other_fields_does_not_bump_password_changed_at() {
        let (conn, key) = setup_with_key();
        let summary = insert_item(&conn, &key, &sample_input()).unwrap();
        let before: String = conn
            .query_row(
                "SELECT password_changed_at FROM items WHERE id = ?1",
                params![summary.id],
                |r| r.get(0),
            )
            .unwrap();

        std::thread::sleep(std::time::Duration::from_millis(5));
        update_item(&conn, &key, &summary.id, &sample_update(None)).unwrap();

        let after: String = conn
            .query_row(
                "SELECT password_changed_at FROM items WHERE id = ?1",
                params![summary.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(before, after);
    }

    #[test]
    fn item_without_totp_has_totp_false() {
        let (conn, key) = setup_with_key();
        let summary = insert_item(&conn, &key, &sample_input()).unwrap();
        let detail = get_item_detail(&conn, &key, &summary.id).unwrap();
        assert!(!detail.has_totp);
    }

    #[test]
    fn creating_item_with_totp_sets_has_totp_and_generates_codes() {
        let (conn, key) = setup_with_key();
        let mut input = sample_input();
        input.totp = Some(sample_totp_input());
        let summary = insert_item(&conn, &key, &input).unwrap();

        let detail = get_item_detail(&conn, &key, &summary.id).unwrap();
        assert!(detail.has_totp);

        let code = get_totp_code(&conn, &key, &summary.id).unwrap();
        assert_eq!(code.code.len(), 6);
        assert_eq!(code.period, 30);
    }

    #[test]
    fn reveal_totp_secret_returns_an_equivalent_base32_secret() {
        let (conn, key) = setup_with_key();
        let mut input = sample_input();
        input.totp = Some(sample_totp_input());
        let summary = insert_item(&conn, &key, &input).unwrap();

        let revealed = reveal_totp_secret(&conn, &key, &summary.id).unwrap();
        // Re-decoding should yield the same raw secret bytes, even if the
        // displayed formatting (padding) differs from what was typed.
        assert_eq!(
            totp::decode_secret(&revealed).unwrap(),
            totp::decode_secret(&sample_totp_input().secret).unwrap()
        );
    }

    #[test]
    fn get_totp_code_on_item_without_totp_returns_not_found() {
        let (conn, key) = setup_with_key();
        let summary = insert_item(&conn, &key, &sample_input()).unwrap();
        let result = get_totp_code(&conn, &key, &summary.id);
        assert!(matches!(result, Err(VaultError::NotFound)));
    }

    #[test]
    fn update_item_can_add_totp_to_an_item_that_lacked_one() {
        let (conn, key) = setup_with_key();
        let summary = insert_item(&conn, &key, &sample_input()).unwrap();
        let mut update = sample_update(None);
        update.totp = Some(sample_totp_input());
        update_item(&conn, &key, &summary.id, &update).unwrap();

        let detail = get_item_detail(&conn, &key, &summary.id).unwrap();
        assert!(detail.has_totp);
    }

    #[test]
    fn update_item_without_totp_change_keeps_existing_totp() {
        let (conn, key) = setup_with_key();
        let mut input = sample_input();
        input.totp = Some(sample_totp_input());
        let summary = insert_item(&conn, &key, &input).unwrap();

        update_item(&conn, &key, &summary.id, &sample_update(None)).unwrap();

        let detail = get_item_detail(&conn, &key, &summary.id).unwrap();
        assert!(detail.has_totp);
    }

    #[test]
    fn update_item_with_remove_totp_clears_it() {
        let (conn, key) = setup_with_key();
        let mut input = sample_input();
        input.totp = Some(sample_totp_input());
        let summary = insert_item(&conn, &key, &input).unwrap();

        let mut update = sample_update(None);
        update.remove_totp = true;
        update_item(&conn, &key, &summary.id, &update).unwrap();

        let detail = get_item_detail(&conn, &key, &summary.id).unwrap();
        assert!(!detail.has_totp);
    }

    #[test]
    fn list_export_items_decrypts_all_fields_including_totp() {
        let (conn, key) = setup_with_key();
        let mut input = sample_input();
        input.totp = Some(sample_totp_input());
        insert_item(&conn, &key, &input).unwrap();

        let items = list_export_items(&conn, &key).unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].title, "GitHub");
        assert_eq!(items[0].password, "correct-horse-battery-staple");
        assert_eq!(items[0].username.as_deref(), Some("gburpy"));
        assert_eq!(items[0].totp_algorithm.as_deref(), Some("SHA1"));
        assert_eq!(items[0].totp_digits, Some(6));
        assert!(items[0].totp_secret.is_some());
    }

    #[test]
    fn list_export_items_on_item_without_totp_has_none_totp_fields() {
        let (conn, key) = setup_with_key();
        insert_item(&conn, &key, &sample_input()).unwrap();

        let items = list_export_items(&conn, &key).unwrap();
        assert_eq!(items.len(), 1);
        assert!(items[0].totp_secret.is_none());
    }

    #[test]
    fn list_health_inputs_decrypts_passwords_for_all_items() {
        let (conn, key) = setup_with_key();
        insert_item(&conn, &key, &sample_input()).unwrap();
        let inputs = list_health_inputs(&conn, &key).unwrap();
        assert_eq!(inputs.len(), 1);
        assert_eq!(inputs[0].password, "correct-horse-battery-staple");
        assert_eq!(inputs[0].title, "GitHub");
    }

    #[test]
    fn breach_status_upsert_then_list_roundtrips() {
        let (conn, key) = setup_with_key();
        let summary = insert_item(&conn, &key, &sample_input()).unwrap();
        upsert_breach_status(&conn, &summary.id, true, "2026-01-01T00:00:00Z").unwrap();

        let statuses = list_breach_status(&conn).unwrap();
        assert_eq!(statuses.len(), 1);
        assert!(statuses[0].breached);

        upsert_breach_status(&conn, &summary.id, false, "2026-02-01T00:00:00Z").unwrap();
        let statuses = list_breach_status(&conn).unwrap();
        assert_eq!(statuses.len(), 1);
        assert!(!statuses[0].breached);
    }

    #[test]
    fn toggle_favorite_flips_state() {
        let (conn, key) = setup_with_key();
        let summary = insert_item(&conn, &key, &sample_input()).unwrap();
        assert!(!summary.favorite);

        let updated = toggle_favorite(&conn, &summary.id).unwrap();
        assert!(updated.favorite);

        let updated2 = toggle_favorite(&conn, &summary.id).unwrap();
        assert!(!updated2.favorite);
    }

    // --- item types, custom fields, search ---

    fn secure_note_input() -> NewItemInput {
        NewItemInput {
            title: "Wifi recovery key".into(),
            website: None,
            category: "Personal".into(),
            tags: vec![],
            username: None,
            email: None,
            password: String::new(),
            notes: Some("XXXXX-XXXXX-XXXXX".into()),
            totp: None,
            item_type: "secure_note".into(),
            credit_card: None,
            custom_fields: Vec::new(),
        }
    }

    fn credit_card_item_input() -> NewItemInput {
        NewItemInput {
            title: "Visa".into(),
            website: None,
            category: "Finance".into(),
            tags: vec![],
            username: None,
            email: None,
            password: String::new(),
            notes: None,
            totp: None,
            item_type: "credit_card".into(),
            credit_card: Some(sample_credit_card_input()),
            custom_fields: Vec::new(),
        }
    }

    #[test]
    fn login_item_defaults_to_login_type() {
        let (conn, key) = setup_with_key();
        let summary = insert_item(&conn, &key, &sample_input()).unwrap();
        assert_eq!(summary.item_type, "login");
        let detail = get_item_detail(&conn, &key, &summary.id).unwrap();
        assert_eq!(detail.item_type, "login");
        assert!(detail.credit_card.is_none());
    }

    #[test]
    fn secure_note_stores_and_reveals_notes_with_empty_password() {
        let (conn, key) = setup_with_key();
        let summary = insert_item(&conn, &key, &secure_note_input()).unwrap();
        assert_eq!(summary.item_type, "secure_note");

        let detail = get_item_detail(&conn, &key, &summary.id).unwrap();
        assert_eq!(detail.notes.as_deref(), Some("XXXXX-XXXXX-XXXXX"));

        let pw = reveal_password(&conn, &key, &summary.id).unwrap();
        assert_eq!(pw, "");
    }

    #[test]
    fn credit_card_summary_shows_cardholder_and_expiry_but_not_secrets() {
        let (conn, key) = setup_with_key();
        let summary = insert_item(&conn, &key, &credit_card_item_input()).unwrap();

        let detail = get_item_detail(&conn, &key, &summary.id).unwrap();
        let cc = detail.credit_card.expect("credit card summary present");
        assert_eq!(cc.cardholder.as_deref(), Some("Jane Doe"));
        assert_eq!(cc.expiry.as_deref(), Some("12/28"));
    }

    #[test]
    fn reveal_credit_card_decrypts_number_cvv_and_pin() {
        let (conn, key) = setup_with_key();
        let summary = insert_item(&conn, &key, &credit_card_item_input()).unwrap();

        let secrets = reveal_credit_card(&conn, &key, &summary.id).unwrap();
        assert_eq!(secrets.card_number.as_deref(), Some("4111111111111111"));
        assert_eq!(secrets.cvv.as_deref(), Some("123"));
        assert_eq!(secrets.pin.as_deref(), Some("4321"));
    }

    #[test]
    fn raw_database_bytes_do_not_contain_plaintext_card_number() {
        let (conn, key) = setup_with_key();
        insert_item(&conn, &key, &credit_card_item_input()).unwrap();
        let ct: Vec<u8> = conn
            .query_row("SELECT card_number_ct FROM items LIMIT 1", [], |row| row.get(0))
            .unwrap();
        let needle = b"4111111111111111";
        assert!(!ct.windows(needle.len()).any(|w| w == needle));
    }

    #[test]
    fn update_credit_card_with_none_keeps_existing_secrets() {
        let (conn, key) = setup_with_key();
        let summary = insert_item(&conn, &key, &credit_card_item_input()).unwrap();

        let mut update = sample_update(None);
        update.credit_card = None;
        update_item(&conn, &key, &summary.id, &update).unwrap();

        let secrets = reveal_credit_card(&conn, &key, &summary.id).unwrap();
        assert_eq!(secrets.card_number.as_deref(), Some("4111111111111111"));
    }

    #[test]
    fn update_credit_card_with_some_replaces_all_fields() {
        let (conn, key) = setup_with_key();
        let summary = insert_item(&conn, &key, &credit_card_item_input()).unwrap();

        let mut update = sample_update(None);
        update.credit_card = Some(CreditCardInput {
            cardholder: Some("John Smith".into()),
            card_number: Some("5555555555554444".into()),
            expiry: Some("01/30".into()),
            cvv: Some("999".into()),
            pin: Some("0000".into()),
        });
        update_item(&conn, &key, &summary.id, &update).unwrap();

        let secrets = reveal_credit_card(&conn, &key, &summary.id).unwrap();
        assert_eq!(secrets.card_number.as_deref(), Some("5555555555554444"));
        let detail = get_item_detail(&conn, &key, &summary.id).unwrap();
        assert_eq!(detail.credit_card.unwrap().cardholder.as_deref(), Some("John Smith"));
    }

    fn custom_field(label: &str, value: &str, hidden: bool) -> CustomFieldInput {
        CustomFieldInput { label: label.into(), value: value.into(), hidden }
    }

    #[test]
    fn custom_fields_are_created_and_listed_in_order() {
        let (conn, key) = setup_with_key();
        let mut input = sample_input();
        input.custom_fields = vec![
            custom_field("Security question", "Mother's maiden name", false),
            custom_field("API key", "sk-secret", true),
        ];
        let summary = insert_item(&conn, &key, &input).unwrap();

        let detail = get_item_detail(&conn, &key, &summary.id).unwrap();
        assert_eq!(detail.custom_fields.len(), 2);
        assert_eq!(detail.custom_fields[0].label, "Security question");
        assert!(!detail.custom_fields[0].hidden);
        assert_eq!(detail.custom_fields[1].label, "API key");
        assert!(detail.custom_fields[1].hidden);
        assert_eq!(detail.custom_fields[1].value, "sk-secret");
    }

    #[test]
    fn updating_custom_fields_fully_replaces_the_previous_set() {
        let (conn, key) = setup_with_key();
        let mut input = sample_input();
        input.custom_fields = vec![custom_field("Old field", "old value", false)];
        let summary = insert_item(&conn, &key, &input).unwrap();

        let mut update = sample_update(None);
        update.custom_fields = vec![custom_field("New field", "new value", false)];
        update_item(&conn, &key, &summary.id, &update).unwrap();

        let detail = get_item_detail(&conn, &key, &summary.id).unwrap();
        assert_eq!(detail.custom_fields.len(), 1);
        assert_eq!(detail.custom_fields[0].label, "New field");
    }

    #[test]
    fn deleting_an_item_cascades_to_its_custom_fields() {
        let (conn, key) = setup_with_key();
        let mut input = sample_input();
        input.custom_fields = vec![custom_field("Field", "value", false)];
        let summary = insert_item(&conn, &key, &input).unwrap();

        delete_item(&conn, &summary.id).unwrap();

        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM custom_fields", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn search_with_empty_query_returns_all_items() {
        let (conn, key) = setup_with_key();
        insert_item(&conn, &key, &sample_input()).unwrap();
        insert_item(&conn, &key, &secure_note_input()).unwrap();
        assert_eq!(search_items(&conn, &key, "").unwrap().len(), 2);
    }

    #[test]
    fn search_matches_plaintext_title() {
        let (conn, key) = setup_with_key();
        insert_item(&conn, &key, &sample_input()).unwrap();
        let results = search_items(&conn, &key, "github").unwrap();
        assert_eq!(results.len(), 1);
    }

    #[test]
    fn search_matches_decrypted_notes_that_plaintext_filter_would_miss() {
        let (conn, key) = setup_with_key();
        insert_item(&conn, &key, &sample_input()).unwrap(); // notes contain "1Password"
        let results = search_items(&conn, &key, "1password").unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].title, "GitHub");
    }

    #[test]
    fn search_matches_hidden_custom_field_values() {
        let (conn, key) = setup_with_key();
        let mut input = sample_input();
        input.custom_fields = vec![custom_field("API key", "sk-very-unique-token", true)];
        insert_item(&conn, &key, &input).unwrap();

        let results = search_items(&conn, &key, "very-unique-token").unwrap();
        assert_eq!(results.len(), 1);
    }

    #[test]
    fn search_matches_credit_card_cardholder() {
        let (conn, key) = setup_with_key();
        insert_item(&conn, &key, &credit_card_item_input()).unwrap();
        let results = search_items(&conn, &key, "jane doe").unwrap();
        assert_eq!(results.len(), 1);
    }

    #[test]
    fn search_is_case_insensitive_and_excludes_non_matches() {
        let (conn, key) = setup_with_key();
        insert_item(&conn, &key, &sample_input()).unwrap();
        assert_eq!(search_items(&conn, &key, "GITHUB").unwrap().len(), 1);
        assert_eq!(search_items(&conn, &key, "nonexistent-xyz").unwrap().len(), 0);
    }
}
