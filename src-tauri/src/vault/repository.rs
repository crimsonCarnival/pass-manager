use rusqlite::{params, Connection};

use crate::crypto::{aead, kdf};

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
    let (salt, canary_nonce, canary_ct): (Vec<u8>, Vec<u8>, Vec<u8>) = conn
        .query_row(
            "SELECT kdf_salt, canary_nonce, canary_ciphertext FROM vault_meta WHERE id = 1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .map_err(|_| VaultError::NotFound)?;

    let key = kdf::derive_key(password, &salt).map_err(|e| VaultError::Crypto(e.to_string()))?;
    aead::decrypt(&key, &canary_nonce, &canary_ct).map_err(|_| VaultError::WrongPassword)?;
    Ok(key)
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
