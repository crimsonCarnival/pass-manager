use rusqlite::Connection;

use super::error::VaultError;

pub fn initialize_schema(conn: &Connection) -> Result<(), VaultError> {
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS vault_meta (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            kdf_salt BLOB NOT NULL,
            argon2_mem_kib INTEGER NOT NULL,
            argon2_iterations INTEGER NOT NULL,
            argon2_parallelism INTEGER NOT NULL,
            canary_nonce BLOB NOT NULL,
            canary_ciphertext BLOB NOT NULL
        );
        CREATE TABLE IF NOT EXISTS items (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            website TEXT,
            category TEXT NOT NULL,
            tags TEXT NOT NULL,
            favorite INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            modified_at TEXT NOT NULL,
            username_nonce BLOB, username_ct BLOB,
            email_nonce BLOB, email_ct BLOB,
            password_nonce BLOB NOT NULL, password_ct BLOB NOT NULL,
            notes_nonce BLOB, notes_ct BLOB
        );
        CREATE INDEX IF NOT EXISTS idx_items_title ON items(title);
        CREATE TABLE IF NOT EXISTS password_history (
            id TEXT PRIMARY KEY,
            item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
            password_nonce BLOB NOT NULL,
            password_ct BLOB NOT NULL,
            changed_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_password_history_item ON password_history(item_id);
        ",
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn creates_vault_meta_and_items_tables() {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema(&conn).unwrap();

        let mut stmt = conn
            .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
            .unwrap();
        let names: Vec<String> = stmt
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();

        assert!(names.contains(&"vault_meta".to_string()));
        assert!(names.contains(&"items".to_string()));
    }

    #[test]
    fn is_idempotent() {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema(&conn).unwrap();
        initialize_schema(&conn).unwrap();
    }
}
