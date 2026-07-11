use rusqlite::{params, Connection};
use uuid::Uuid;

use crate::crypto::{aead, kdf};
use crate::vault::model::{ItemDetail, ItemInput, ItemSummary, NewItemInput, PasswordHistoryEntry};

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

fn fetch_item_summary(conn: &Connection, id: &str) -> Result<ItemSummary, VaultError> {
    conn.query_row(
        "SELECT id, title, website, category, tags, favorite, created_at, modified_at FROM items WHERE id = ?1",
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

    conn.execute(
        "INSERT INTO items (id, title, website, category, tags, favorite, created_at, modified_at,
         username_nonce, username_ct, email_nonce, email_ct, password_nonce, password_ct, notes_nonce, notes_ct)
         VALUES (?1,?2,?3,?4,?5,0,?6,?6,?7,?8,?9,?10,?11,?12,?13,?14)",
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
            notes_ct
        ],
    )?;

    fetch_item_summary(conn, &id)
}

pub fn list_item_summaries(conn: &Connection) -> Result<Vec<ItemSummary>, VaultError> {
    let mut stmt = conn.prepare(
        "SELECT id, title, website, category, tags, favorite, created_at, modified_at FROM items ORDER BY title COLLATE NOCASE",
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
        })
    })?;
    rows.collect::<Result<Vec<_>, _>>().map_err(VaultError::from)
}

pub fn get_item_detail(conn: &Connection, key: &[u8; 32], id: &str) -> Result<ItemDetail, VaultError> {
    let row = conn
        .query_row(
            "SELECT id, title, website, category, tags, favorite, created_at, modified_at,
                    username_nonce, username_ct, email_nonce, email_ct, notes_nonce, notes_ct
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
    ) = row;

    Ok(ItemDetail {
        id,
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

    let changed = match &input.password {
        Some(password) => {
            let current = reveal_password(conn, key, id).ok();
            if current.as_deref() != Some(password.as_str()) {
                if let Some((old_nonce, old_ct)) = fetch_password_ciphertext(conn, id)? {
                    conn.execute(
                        "INSERT INTO password_history (id, item_id, password_nonce, password_ct, changed_at)
                         VALUES (?1,?2,?3,?4,?5)",
                        params![Uuid::new_v4().to_string(), id, old_nonce, old_ct, now],
                    )?;
                }
            }
            let (password_nonce, password_ct) = aead::encrypt(key, password.as_bytes())
                .map_err(|e| VaultError::Crypto(e.to_string()))?;
            conn.execute(
                "UPDATE items SET title=?1, website=?2, category=?3, tags=?4, favorite=?5, modified_at=?6,
                 username_nonce=?7, username_ct=?8, email_nonce=?9, email_ct=?10,
                 password_nonce=?11, password_ct=?12, notes_nonce=?13, notes_ct=?14
                 WHERE id=?15",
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
                    password_nonce.to_vec(),
                    password_ct,
                    notes_nonce,
                    notes_ct,
                    id
                ],
            )?
        }
        None => conn.execute(
            "UPDATE items SET title=?1, website=?2, category=?3, tags=?4, favorite=?5, modified_at=?6,
             username_nonce=?7, username_ct=?8, email_nonce=?9, email_ct=?10,
             notes_nonce=?11, notes_ct=?12
             WHERE id=?13",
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
                id
            ],
        )?,
    };

    if changed == 0 {
        return Err(VaultError::NotFound);
    }
    fetch_item_summary(conn, id)
}

pub fn delete_item(conn: &Connection, id: &str) -> Result<(), VaultError> {
    let changed = conn.execute("DELETE FROM items WHERE id = ?1", params![id])?;
    if changed == 0 {
        return Err(VaultError::NotFound);
    }
    Ok(())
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
    fn toggle_favorite_flips_state() {
        let (conn, key) = setup_with_key();
        let summary = insert_item(&conn, &key, &sample_input()).unwrap();
        assert!(!summary.favorite);

        let updated = toggle_favorite(&conn, &summary.id).unwrap();
        assert!(updated.favorite);

        let updated2 = toggle_favorite(&conn, &summary.id).unwrap();
        assert!(!updated2.favorite);
    }
}
