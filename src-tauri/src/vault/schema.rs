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
            password_changed_at TEXT NOT NULL DEFAULT '',
            username_nonce BLOB, username_ct BLOB,
            email_nonce BLOB, email_ct BLOB,
            password_nonce BLOB NOT NULL, password_ct BLOB NOT NULL,
            notes_nonce BLOB, notes_ct BLOB,
            totp_secret_nonce BLOB, totp_secret_ct BLOB,
            totp_algorithm TEXT, totp_digits INTEGER, totp_period INTEGER,
            item_type TEXT NOT NULL DEFAULT 'login',
            cardholder_nonce BLOB, cardholder_ct BLOB,
            card_number_nonce BLOB, card_number_ct BLOB,
            expiry TEXT,
            cvv_nonce BLOB, cvv_ct BLOB,
            pin_nonce BLOB, pin_ct BLOB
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
        CREATE TABLE IF NOT EXISTS breach_status (
            item_id TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
            breached INTEGER NOT NULL,
            checked_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS custom_fields (
            id TEXT PRIMARY KEY,
            item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
            label TEXT NOT NULL,
            value_nonce BLOB NOT NULL, value_ct BLOB NOT NULL,
            hidden INTEGER NOT NULL DEFAULT 0,
            sort_order INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_custom_fields_item ON custom_fields(item_id);
        ",
    )?;
    migrate_password_changed_at(conn)?;
    migrate_totp_columns(conn)?;
    migrate_item_type_columns(conn)?;
    Ok(())
}

fn items_columns(conn: &Connection) -> Result<Vec<String>, VaultError> {
    let mut stmt = conn.prepare("PRAGMA table_info(items)")?;
    let names = stmt
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(names)
}

/// Vaults created before password history/health existed lack this column.
/// The bundled SQLite version here doesn't support `ADD COLUMN IF NOT
/// EXISTS`, so existence is checked via `PRAGMA table_info` instead.
fn migrate_password_changed_at(conn: &Connection) -> Result<(), VaultError> {
    let columns = items_columns(conn)?;
    if !columns.iter().any(|name| name == "password_changed_at") {
        conn.execute_batch(
            "ALTER TABLE items ADD COLUMN password_changed_at TEXT NOT NULL DEFAULT '';
             UPDATE items SET password_changed_at = modified_at WHERE password_changed_at = '';",
        )?;
    }
    Ok(())
}

/// Vaults created before TOTP existed lack these columns. All nullable — no
/// backfill needed, absence just means "no TOTP configured for this item".
fn migrate_totp_columns(conn: &Connection) -> Result<(), VaultError> {
    let columns = items_columns(conn)?;
    if !columns.iter().any(|name| name == "totp_secret_nonce") {
        conn.execute_batch(
            "ALTER TABLE items ADD COLUMN totp_secret_nonce BLOB;
             ALTER TABLE items ADD COLUMN totp_secret_ct BLOB;
             ALTER TABLE items ADD COLUMN totp_algorithm TEXT;
             ALTER TABLE items ADD COLUMN totp_digits INTEGER;
             ALTER TABLE items ADD COLUMN totp_period INTEGER;",
        )?;
    }
    Ok(())
}

/// Vaults created before item types existed lack these columns.
fn migrate_item_type_columns(conn: &Connection) -> Result<(), VaultError> {
    let columns = items_columns(conn)?;
    if !columns.iter().any(|name| name == "item_type") {
        conn.execute_batch(
            "ALTER TABLE items ADD COLUMN item_type TEXT NOT NULL DEFAULT 'login';
             ALTER TABLE items ADD COLUMN cardholder_nonce BLOB;
             ALTER TABLE items ADD COLUMN cardholder_ct BLOB;
             ALTER TABLE items ADD COLUMN card_number_nonce BLOB;
             ALTER TABLE items ADD COLUMN card_number_ct BLOB;
             ALTER TABLE items ADD COLUMN expiry TEXT;
             ALTER TABLE items ADD COLUMN cvv_nonce BLOB;
             ALTER TABLE items ADD COLUMN cvv_ct BLOB;
             ALTER TABLE items ADD COLUMN pin_nonce BLOB;
             ALTER TABLE items ADD COLUMN pin_ct BLOB;",
        )?;
    }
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

    #[test]
    fn backfills_password_changed_at_on_pre_existing_items_table() {
        let conn = Connection::open_in_memory().unwrap();
        // Simulate a vault created before password_changed_at existed.
        conn.execute_batch(
            "CREATE TABLE items (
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
            INSERT INTO items (id, title, category, tags, created_at, modified_at, password_nonce, password_ct)
            VALUES ('x', 'Old', 'Personal', '[]', '2025-01-01T00:00:00Z', '2025-06-01T00:00:00Z', x'00', x'00');",
        )
        .unwrap();

        initialize_schema(&conn).unwrap();

        let changed_at: String = conn
            .query_row("SELECT password_changed_at FROM items WHERE id = 'x'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(changed_at, "2025-06-01T00:00:00Z");
    }

    #[test]
    fn adds_totp_columns_to_pre_existing_items_table() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE items (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                website TEXT,
                category TEXT NOT NULL,
                tags TEXT NOT NULL,
                favorite INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                modified_at TEXT NOT NULL,
                password_changed_at TEXT NOT NULL DEFAULT '',
                username_nonce BLOB, username_ct BLOB,
                email_nonce BLOB, email_ct BLOB,
                password_nonce BLOB NOT NULL, password_ct BLOB NOT NULL,
                notes_nonce BLOB, notes_ct BLOB
            );",
        )
        .unwrap();

        initialize_schema(&conn).unwrap();

        let columns = items_columns(&conn).unwrap();
        for expected in ["totp_secret_nonce", "totp_secret_ct", "totp_algorithm", "totp_digits", "totp_period"] {
            assert!(columns.iter().any(|c| c == expected), "missing column {expected}");
        }
    }

    #[test]
    fn adds_item_type_and_credit_card_columns_to_pre_existing_items_table() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE items (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                website TEXT,
                category TEXT NOT NULL,
                tags TEXT NOT NULL,
                favorite INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                modified_at TEXT NOT NULL,
                password_changed_at TEXT NOT NULL DEFAULT '',
                username_nonce BLOB, username_ct BLOB,
                email_nonce BLOB, email_ct BLOB,
                password_nonce BLOB NOT NULL, password_ct BLOB NOT NULL,
                notes_nonce BLOB, notes_ct BLOB,
                totp_secret_nonce BLOB, totp_secret_ct BLOB,
                totp_algorithm TEXT, totp_digits INTEGER, totp_period INTEGER
            );
            INSERT INTO items (id, title, category, tags, created_at, modified_at, password_nonce, password_ct)
            VALUES ('x', 'Old', 'Personal', '[]', '2025-01-01T00:00:00Z', '2025-06-01T00:00:00Z', x'00', x'00');",
        )
        .unwrap();

        initialize_schema(&conn).unwrap();

        let columns = items_columns(&conn).unwrap();
        for expected in [
            "item_type", "cardholder_nonce", "cardholder_ct", "card_number_nonce", "card_number_ct",
            "expiry", "cvv_nonce", "cvv_ct", "pin_nonce", "pin_ct",
        ] {
            assert!(columns.iter().any(|c| c == expected), "missing column {expected}");
        }

        let item_type: String = conn
            .query_row("SELECT item_type FROM items WHERE id = 'x'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(item_type, "login");
    }

    #[test]
    fn creates_custom_fields_table() {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema(&conn).unwrap();

        let mut stmt = conn
            .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'custom_fields'")
            .unwrap();
        let names: Vec<String> = stmt
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(names.len(), 1);
    }
}
