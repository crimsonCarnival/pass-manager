# Crypto + Vault Spine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the stubbed unlock flow and mock vault data with a real, locally-encrypted vault: Argon2id key derivation, XChaCha20-Poly1305 field-level encryption, SQLite storage, real create/unlock/lock, and Login item CRUD.

**Architecture:** Rust backend in three layers — `crypto/` (pure KDF + AEAD, no I/O), `vault/` (schema, CRUD, session state), `commands/` (thin Tauri wrappers). Frontend gets a `services/vault.ts` wrapping `invoke()`, a three-way `App.tsx` gate (no-vault / locked / unlocked), and real forms replacing mock data.

**Tech Stack:** Rust: `rusqlite` (bundled SQLite), `argon2`, `chacha20poly1305`, `zeroize`, `uuid`, `chrono`, `thiserror`. Frontend: existing React/TS/Zustand/Tailwind stack, no new frontend deps.

## Global Constraints

- Encryption: XChaCha20-Poly1305 (AEAD), fresh random nonce per write, never reused.
- KDF: Argon2id, memory 64 MiB, iterations 3, parallelism 4.
- Plaintext fields (never encrypted): title, website, category, tags, favorite, created_at, modified_at.
- Encrypted fields: username, email, password, notes — each with its own nonce.
- Session key lives only in Rust backend memory (`Mutex<Option<VaultSession>>`), never serialized to the frontend, zeroized on lock.
- No clipboard handling, no auto-lock timer, no biometrics, no additional item types in this slice.
- No frontend test framework introduced (per project testing policy) — Rust gets full unit/integration tests; frontend verified manually + screenshots.
- All commands run from `src-tauri/` unless noted.

---

### Task 1: `crypto::kdf` — Argon2id key derivation

**Files:**
- Modify: `src-tauri/Cargo.toml`
- Create: `src-tauri/src/crypto/mod.rs`
- Create: `src-tauri/src/crypto/kdf.rs`

**Interfaces:**
- Produces: `crypto::kdf::derive_key(password: &str, salt: &[u8]) -> Result<[u8; 32], KdfError>`, `crypto::kdf::generate_salt() -> [u8; 16]`, constants `ARGON2_MEM_KIB`, `ARGON2_ITERATIONS`, `ARGON2_PARALLELISM`, `SALT_LEN`, `KEY_LEN`.

- [ ] **Step 1: Add dependencies**

In `src-tauri/Cargo.toml`, under `[dependencies]`, add:

```toml
argon2 = "0.5"
rand = "0.8"
thiserror = "1"
```

- [ ] **Step 2: Create `src-tauri/src/crypto/mod.rs`**

```rust
pub mod kdf;
```

- [ ] **Step 3: Write the failing test in `src-tauri/src/crypto/kdf.rs`**

```rust
use argon2::{Algorithm, Argon2, Params, Version};
use rand::RngCore;
use thiserror::Error;

pub const ARGON2_MEM_KIB: u32 = 65536; // 64 MiB
pub const ARGON2_ITERATIONS: u32 = 3;
pub const ARGON2_PARALLELISM: u32 = 4;
pub const SALT_LEN: usize = 16;
pub const KEY_LEN: usize = 32;

#[derive(Debug, Error)]
pub enum KdfError {
    #[error("key derivation failed")]
    DerivationFailed,
}

pub fn generate_salt() -> [u8; SALT_LEN] {
    let mut salt = [0u8; SALT_LEN];
    rand::rngs::OsRng.fill_bytes(&mut salt);
    salt
}

pub fn derive_key(password: &str, salt: &[u8]) -> Result<[u8; KEY_LEN], KdfError> {
    let params = Params::new(ARGON2_MEM_KIB, ARGON2_ITERATIONS, ARGON2_PARALLELISM, Some(KEY_LEN))
        .map_err(|_| KdfError::DerivationFailed)?;
    let argon2 = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut key = [0u8; KEY_LEN];
    argon2
        .hash_password_into(password.as_bytes(), salt, &mut key)
        .map_err(|_| KdfError::DerivationFailed)?;
    Ok(key)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn derive_key_is_deterministic_for_same_password_and_salt() {
        let salt = generate_salt();
        let key1 = derive_key("correct-horse-battery", &salt).unwrap();
        let key2 = derive_key("correct-horse-battery", &salt).unwrap();
        assert_eq!(key1, key2);
    }

    #[test]
    fn derive_key_differs_for_different_passwords() {
        let salt = generate_salt();
        let key1 = derive_key("password-one", &salt).unwrap();
        let key2 = derive_key("password-two", &salt).unwrap();
        assert_ne!(key1, key2);
    }

    #[test]
    fn derive_key_differs_for_different_salts() {
        let key1 = derive_key("same-password", &generate_salt()).unwrap();
        let key2 = derive_key("same-password", &generate_salt()).unwrap();
        assert_ne!(key1, key2);
    }

    #[test]
    fn generate_salt_is_random_across_calls() {
        let a = generate_salt();
        let b = generate_salt();
        assert_ne!(a, b);
    }
}
```

- [ ] **Step 4: Register the module in `src-tauri/src/lib.rs`**

Add near the top of `src-tauri/src/lib.rs` (do not remove the existing `greet` command yet — that happens in Task 11):

```rust
mod crypto;
```

- [ ] **Step 5: Run the tests**

```bash
cd src-tauri && cargo test crypto::kdf::tests -- --nocapture
```

Expected: 4 tests pass (first run compiles argon2/rand — may take a minute).

- [ ] **Step 6: Commit**

```bash
git add src-tauri/Cargo.toml src-tauri/Cargo.lock src-tauri/src/crypto/mod.rs src-tauri/src/crypto/kdf.rs src-tauri/src/lib.rs
git commit -m "feat(crypto): add Argon2id key derivation"
```

---

### Task 2: `crypto::aead` — XChaCha20-Poly1305 encrypt/decrypt

**Files:**
- Modify: `src-tauri/Cargo.toml`
- Modify: `src-tauri/src/crypto/mod.rs`
- Create: `src-tauri/src/crypto/aead.rs`

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces: `crypto::aead::encrypt(key: &[u8; 32], plaintext: &[u8]) -> Result<([u8; 24], Vec<u8>), AeadError>`, `crypto::aead::decrypt(key: &[u8; 32], nonce: &[u8], ciphertext: &[u8]) -> Result<Vec<u8>, AeadError>`, `crypto::aead::NONCE_LEN`.

- [ ] **Step 1: Add dependency**

In `src-tauri/Cargo.toml`:

```toml
chacha20poly1305 = "0.10"
```

- [ ] **Step 2: Write the failing test in `src-tauri/src/crypto/aead.rs`**

```rust
use chacha20poly1305::aead::Aead;
use chacha20poly1305::{Key, KeyInit, XChaCha20Poly1305, XNonce};
use rand::RngCore;
use thiserror::Error;

pub const NONCE_LEN: usize = 24;

#[derive(Debug, Error)]
pub enum AeadError {
    #[error("encryption failed")]
    EncryptFailed,
    #[error("decryption failed: wrong key or tampered data")]
    DecryptFailed,
}

fn generate_nonce() -> [u8; NONCE_LEN] {
    let mut nonce = [0u8; NONCE_LEN];
    rand::rngs::OsRng.fill_bytes(&mut nonce);
    nonce
}

pub fn encrypt(key: &[u8; 32], plaintext: &[u8]) -> Result<([u8; NONCE_LEN], Vec<u8>), AeadError> {
    let cipher = XChaCha20Poly1305::new(Key::from_slice(key));
    let nonce_bytes = generate_nonce();
    let ciphertext = cipher
        .encrypt(XNonce::from_slice(&nonce_bytes), plaintext)
        .map_err(|_| AeadError::EncryptFailed)?;
    Ok((nonce_bytes, ciphertext))
}

pub fn decrypt(key: &[u8; 32], nonce: &[u8], ciphertext: &[u8]) -> Result<Vec<u8>, AeadError> {
    let cipher = XChaCha20Poly1305::new(Key::from_slice(key));
    cipher
        .decrypt(XNonce::from_slice(nonce), ciphertext)
        .map_err(|_| AeadError::DecryptFailed)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_key() -> [u8; 32] {
        [7u8; 32]
    }

    #[test]
    fn encrypt_then_decrypt_round_trips() {
        let key = test_key();
        let (nonce, ct) = encrypt(&key, b"hunter2").unwrap();
        let pt = decrypt(&key, &nonce, &ct).unwrap();
        assert_eq!(pt, b"hunter2");
    }

    #[test]
    fn decrypt_with_wrong_key_fails() {
        let key = test_key();
        let wrong_key = [9u8; 32];
        let (nonce, ct) = encrypt(&key, b"hunter2").unwrap();
        let result = decrypt(&wrong_key, &nonce, &ct);
        assert!(matches!(result, Err(AeadError::DecryptFailed)));
    }

    #[test]
    fn decrypt_with_tampered_ciphertext_fails() {
        let key = test_key();
        let (nonce, mut ct) = encrypt(&key, b"hunter2").unwrap();
        ct[0] ^= 0xFF;
        let result = decrypt(&key, &nonce, &ct);
        assert!(matches!(result, Err(AeadError::DecryptFailed)));
    }

    #[test]
    fn nonces_are_unique_across_many_calls() {
        let key = test_key();
        let mut nonces = std::collections::HashSet::new();
        for _ in 0..200 {
            let (nonce, _) = encrypt(&key, b"x").unwrap();
            assert!(nonces.insert(nonce), "nonce collision detected");
        }
    }
}
```

- [ ] **Step 3: Register the module in `src-tauri/src/crypto/mod.rs`**

```rust
pub mod aead;
pub mod kdf;
```

- [ ] **Step 4: Run the tests**

```bash
cd src-tauri && cargo test crypto::aead::tests -- --nocapture
```

Expected: 4 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src-tauri/Cargo.toml src-tauri/Cargo.lock src-tauri/src/crypto/mod.rs src-tauri/src/crypto/aead.rs
git commit -m "feat(crypto): add XChaCha20-Poly1305 AEAD encrypt/decrypt"
```

---

### Task 3: `vault::error` — shared error type

**Files:**
- Create: `src-tauri/src/vault/mod.rs`
- Create: `src-tauri/src/vault/error.rs`

**Interfaces:**
- Produces: `vault::error::VaultError` enum (variants: `Locked`, `WrongPassword`, `AlreadyExists`, `NotFound`, `Io(String)`, `Db(String)`, `Crypto(String)`), serializes as `{"kind": "...", "message": "..."}` (message omitted for unit variants), implements `std::error::Error`, `From<std::io::Error>`. `From<rusqlite::Error>` is added in Task 4, once the `rusqlite` dependency exists.

- [ ] **Step 1: Write `src-tauri/src/vault/error.rs`**

```rust
use serde::Serialize;

#[derive(Debug, Serialize)]
#[serde(tag = "kind", content = "message")]
pub enum VaultError {
    Locked,
    WrongPassword,
    AlreadyExists,
    NotFound,
    Io(String),
    Db(String),
    Crypto(String),
}

impl std::fmt::Display for VaultError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            VaultError::Locked => write!(f, "vault is locked"),
            VaultError::WrongPassword => write!(f, "incorrect master password"),
            VaultError::AlreadyExists => write!(f, "vault already exists"),
            VaultError::NotFound => write!(f, "item not found"),
            VaultError::Io(m) => write!(f, "io error: {m}"),
            VaultError::Db(m) => write!(f, "database error: {m}"),
            VaultError::Crypto(m) => write!(f, "crypto error: {m}"),
        }
    }
}

impl std::error::Error for VaultError {}

impl From<std::io::Error> for VaultError {
    fn from(e: std::io::Error) -> Self {
        VaultError::Io(e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unit_variant_serializes_without_message_field() {
        let json = serde_json::to_string(&VaultError::Locked).unwrap();
        assert_eq!(json, r#"{"kind":"Locked"}"#);
    }

    #[test]
    fn tuple_variant_serializes_with_message_field() {
        let json = serde_json::to_string(&VaultError::Db("boom".into())).unwrap();
        assert_eq!(json, r#"{"kind":"Db","message":"boom"}"#);
    }
}
```

Note: `VaultError::Db` exists as a variant now but nothing constructs it until Task 4 adds `From<rusqlite::Error>` — that's expected, not a bug.

- [ ] **Step 2: Create `src-tauri/src/vault/mod.rs`**

```rust
pub mod error;

pub use error::VaultError;
```

- [ ] **Step 3: Register in `src-tauri/src/lib.rs`**

```rust
mod vault;
```

- [ ] **Step 4: Run the tests**

```bash
cd src-tauri && cargo test vault::error::tests -- --nocapture
```

Expected: 2 tests pass. These tests only construct `VaultError` variants directly and don't need `rusqlite` — that dependency and the `From<rusqlite::Error>` impl land in Task 4.

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/vault/mod.rs src-tauri/src/vault/error.rs src-tauri/src/lib.rs
git commit -m "feat(vault): add VaultError type"
```

---

### Task 4: `vault::schema` — SQLite schema

**Files:**
- Modify: `src-tauri/Cargo.toml`
- Modify: `src-tauri/src/vault/mod.rs`
- Create: `src-tauri/src/vault/schema.rs`

**Interfaces:**
- Consumes: `vault::error::VaultError` (Task 3).
- Produces: `vault::schema::initialize_schema(conn: &rusqlite::Connection) -> Result<(), VaultError>`; adds `From<rusqlite::Error> for VaultError`.

- [ ] **Step 1: Add dependency**

In `src-tauri/Cargo.toml`:

```toml
rusqlite = { version = "0.32", features = ["bundled"] }
```

- [ ] **Step 2: Add `From<rusqlite::Error>` to `src-tauri/src/vault/error.rs`**

Now that `rusqlite` is a dependency, add this impl below the existing `From<std::io::Error>` impl:

```rust
impl From<rusqlite::Error> for VaultError {
    fn from(e: rusqlite::Error) -> Self {
        VaultError::Db(e.to_string())
    }
}
```

- [ ] **Step 3: Write the failing test in `src-tauri/src/vault/schema.rs`**

```rust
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
```

- [ ] **Step 4: Register in `src-tauri/src/vault/mod.rs`**

```rust
pub mod error;
pub mod schema;

pub use error::VaultError;
```

- [ ] **Step 5: Run the tests**

```bash
cd src-tauri && cargo test vault:: -- --nocapture
```

Expected: `vault::error::tests` (2, from Task 3) and `vault::schema::tests` (2, new) all pass — this also confirms the `From<rusqlite::Error>` impl added in Step 2 compiles correctly. First run compiles rusqlite's bundled SQLite — may take a couple of minutes.

- [ ] **Step 6: Commit**

```bash
git add src-tauri/Cargo.toml src-tauri/Cargo.lock src-tauri/src/vault/mod.rs src-tauri/src/vault/error.rs src-tauri/src/vault/schema.rs
git commit -m "feat(vault): add SQLite schema and rusqlite error conversion"
```

---

### Task 5: `vault::session` — session state holder

**Files:**
- Modify: `src-tauri/Cargo.toml`
- Modify: `src-tauri/src/vault/mod.rs`
- Create: `src-tauri/src/vault/session.rs`

**Interfaces:**
- Produces: `vault::session::VaultSession { key: Zeroizing<[u8; 32]>, conn: rusqlite::Connection }`, `vault::session::SessionState` (= `Mutex<Option<VaultSession>>`), `vault::session::new_session_state() -> SessionState`.

- [ ] **Step 1: Add dependency**

In `src-tauri/Cargo.toml`:

```toml
zeroize = "1"
```

- [ ] **Step 2: Write `src-tauri/src/vault/session.rs`**

```rust
use std::sync::Mutex;

use rusqlite::Connection;
use zeroize::Zeroizing;

pub struct VaultSession {
    pub key: Zeroizing<[u8; 32]>,
    pub conn: Connection,
}

pub type SessionState = Mutex<Option<VaultSession>>;

pub fn new_session_state() -> SessionState {
    Mutex::new(None)
}

#[cfg(test)]
mod tests {
    use zeroize::Zeroize;

    /// Best-effort regression check: proves the zeroize crate actually clears
    /// the bytes we ask it to clear. We can't safely inspect freed heap memory
    /// from a Rust test (that would be UB), so this documents and locks in the
    /// mechanism `lock_vault` relies on rather than the post-free memory state.
    #[test]
    fn zeroize_clears_key_bytes() {
        let mut key = [0xAAu8; 32];
        key.zeroize();
        assert_eq!(key, [0u8; 32]);
    }
}
```

- [ ] **Step 3: Register in `src-tauri/src/vault/mod.rs`**

```rust
pub mod error;
pub mod schema;
pub mod session;

pub use error::VaultError;
```

- [ ] **Step 4: Run the tests**

```bash
cd src-tauri && cargo test vault::session::tests -- --nocapture
```

Expected: 1 test passes.

- [ ] **Step 5: Commit**

```bash
git add src-tauri/Cargo.toml src-tauri/Cargo.lock src-tauri/src/vault/mod.rs src-tauri/src/vault/session.rs
git commit -m "feat(vault): add session state holder with zeroize-on-lock"
```

---

### Task 6: `vault::model` — data transfer structs

**Files:**
- Modify: `src-tauri/src/vault/mod.rs`
- Create: `src-tauri/src/vault/model.rs`

**Interfaces:**
- Produces: `vault::model::ItemSummary`, `ItemDetail`, `NewItemInput`, `ItemInput` (all `#[serde(rename_all = "camelCase")]`).

- [ ] **Step 1: Write `src-tauri/src/vault/model.rs`**

```rust
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemSummary {
    pub id: String,
    pub title: String,
    pub website: Option<String>,
    pub category: String,
    pub tags: Vec<String>,
    pub favorite: bool,
    pub created_at: String,
    pub modified_at: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemDetail {
    pub id: String,
    pub title: String,
    pub website: Option<String>,
    pub category: String,
    pub tags: Vec<String>,
    pub favorite: bool,
    pub created_at: String,
    pub modified_at: String,
    pub username: Option<String>,
    pub email: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewItemInput {
    pub title: String,
    pub website: Option<String>,
    pub category: String,
    pub tags: Vec<String>,
    pub username: Option<String>,
    pub email: Option<String>,
    pub password: String,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemInput {
    pub title: String,
    pub website: Option<String>,
    pub category: String,
    pub tags: Vec<String>,
    pub favorite: bool,
    pub username: Option<String>,
    pub email: Option<String>,
    /// `None` means "keep the existing password unchanged" — update_item only
    /// re-encrypts the password column when this is `Some`.
    pub password: Option<String>,
    pub notes: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn item_summary_serializes_with_camel_case_keys() {
        let summary = ItemSummary {
            id: "1".into(),
            title: "GitHub".into(),
            website: Some("github.com".into()),
            category: "Work".into(),
            tags: vec!["dev".into()],
            favorite: true,
            created_at: "2026-01-01T00:00:00Z".into(),
            modified_at: "2026-01-01T00:00:00Z".into(),
        };
        let json = serde_json::to_string(&summary).unwrap();
        assert!(json.contains("\"createdAt\""));
        assert!(json.contains("\"modifiedAt\""));
        assert!(!json.contains("created_at"));
    }
}
```

- [ ] **Step 2: Register in `src-tauri/src/vault/mod.rs`**

```rust
pub mod error;
pub mod model;
pub mod schema;
pub mod session;

pub use error::VaultError;
```

- [ ] **Step 3: Run the tests**

```bash
cd src-tauri && cargo test vault::model::tests -- --nocapture
```

Expected: 1 test passes.

- [ ] **Step 4: Commit**

```bash
git add src-tauri/src/vault/mod.rs src-tauri/src/vault/model.rs
git commit -m "feat(vault): add item data transfer structs"
```

---

### Task 7: `vault::repository` — vault meta (create/verify)

**Files:**
- Modify: `src-tauri/src/vault/mod.rs`
- Create: `src-tauri/src/vault/repository.rs`

**Interfaces:**
- Consumes: `crypto::kdf::{derive_key, generate_salt}` (Task 1), `crypto::aead::{encrypt, decrypt}` (Task 2), `vault::error::VaultError` (Task 3), `vault::schema::initialize_schema` (Task 4).
- Produces: `vault::repository::create_vault_meta(conn: &Connection, password: &str) -> Result<[u8; 32], VaultError>`, `vault::repository::vault_meta_exists(conn: &Connection) -> Result<bool, VaultError>`, `vault::repository::verify_password_and_derive_key(conn: &Connection, password: &str) -> Result<[u8; 32], VaultError>`.

- [ ] **Step 1: Write `src-tauri/src/vault/repository.rs`**

```rust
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
```

- [ ] **Step 2: Register in `src-tauri/src/vault/mod.rs`**

```rust
pub mod error;
pub mod model;
pub mod repository;
pub mod schema;
pub mod session;

pub use error::VaultError;
```

- [ ] **Step 3: Run the tests**

```bash
cd src-tauri && cargo test vault::repository::tests -- --nocapture
```

Expected: 4 tests pass.

- [ ] **Step 4: Commit**

```bash
git add src-tauri/src/vault/mod.rs src-tauri/src/vault/repository.rs
git commit -m "feat(vault): add vault meta creation and password verification"
```

---

### Task 8: `vault::repository` — item insert/list

**Files:**
- Modify: `src-tauri/Cargo.toml`
- Modify: `src-tauri/src/vault/repository.rs`

**Interfaces:**
- Consumes: `vault::model::{ItemSummary, NewItemInput}` (Task 6).
- Produces: `vault::repository::insert_item(conn: &Connection, key: &[u8; 32], input: &NewItemInput) -> Result<ItemSummary, VaultError>`, `vault::repository::list_item_summaries(conn: &Connection) -> Result<Vec<ItemSummary>, VaultError>`.

- [ ] **Step 1: Add dependencies**

In `src-tauri/Cargo.toml`:

```toml
uuid = { version = "1", features = ["v4"] }
chrono = { version = "0.4", default-features = false, features = ["clock", "std"] }
serde_json = "1"
```

`serde_json` is likely already present as a transitive dependency of the Tauri scaffold — check `src-tauri/Cargo.toml` first; if a `serde_json = "1"` line already exists under `[dependencies]`, skip re-adding it.

- [ ] **Step 2: Add imports and helpers to `src-tauri/src/vault/repository.rs`**

At the top of the file, change the imports to:

```rust
use rusqlite::{params, Connection};
use uuid::Uuid;

use crate::crypto::{aead, kdf};
use crate::vault::model::{ItemSummary, NewItemInput};

use super::error::VaultError;
```

Add these helpers below the existing `verify_password_and_derive_key` function:

```rust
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
```

- [ ] **Step 3: Write the failing test — add to the bottom of `src-tauri/src/vault/repository.rs`, inside a new test module**

```rust
#[cfg(test)]
mod item_tests {
    use super::*;
    use crate::vault::schema::initialize_schema;

    fn setup_with_key() -> (Connection, [u8; 32]) {
        let conn = Connection::open_in_memory().unwrap();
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
}
```

- [ ] **Step 4: Run the tests to verify they fail**

```bash
cd src-tauri && cargo test vault::repository::item_tests -- --nocapture
```

Expected: FAIL — `insert_item` and `list_item_summaries` not found.

- [ ] **Step 5: Add the implementation to `src-tauri/src/vault/repository.rs`**

```rust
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
```

- [ ] **Step 6: Run the tests to verify they pass**

```bash
cd src-tauri && cargo test vault::repository -- --nocapture
```

Expected: all tests in `vault::repository` pass (meta tests from Task 7 + these two).

- [ ] **Step 7: Commit**

```bash
git add src-tauri/Cargo.toml src-tauri/Cargo.lock src-tauri/src/vault/repository.rs
git commit -m "feat(vault): add item insert and list"
```

---

### Task 9: `vault::repository` — item detail/reveal

**Files:**
- Modify: `src-tauri/src/vault/repository.rs`

**Interfaces:**
- Consumes: `decrypt_optional`, `vault::model::ItemDetail` (Task 6).
- Produces: `vault::repository::get_item_detail(conn: &Connection, key: &[u8; 32], id: &str) -> Result<ItemDetail, VaultError>`, `vault::repository::reveal_password(conn: &Connection, key: &[u8; 32], id: &str) -> Result<String, VaultError>`.

- [ ] **Step 1: Update the import line for `ItemDetail`**

Change:

```rust
use crate::vault::model::{ItemSummary, NewItemInput};
```

to:

```rust
use crate::vault::model::{ItemDetail, ItemSummary, NewItemInput};
```

- [ ] **Step 2: Write the failing tests — add to `item_tests` module**

```rust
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
```

- [ ] **Step 3: Run to verify failure**

```bash
cd src-tauri && cargo test vault::repository::item_tests -- --nocapture
```

Expected: FAIL — `get_item_detail` and `reveal_password` not found.

- [ ] **Step 4: Add the implementation to `src-tauri/src/vault/repository.rs`**

```rust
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
```

- [ ] **Step 5: Run the tests to verify they pass**

```bash
cd src-tauri && cargo test vault::repository -- --nocapture
```

Expected: all `vault::repository` tests pass.

- [ ] **Step 6: Commit**

```bash
git add src-tauri/src/vault/repository.rs
git commit -m "feat(vault): add item detail retrieval and password reveal"
```

---

### Task 10: `vault::repository` — item update/delete/favorite

**Files:**
- Modify: `src-tauri/src/vault/repository.rs`

**Interfaces:**
- Consumes: `vault::model::ItemInput` (Task 6).
- Produces: `vault::repository::update_item(conn: &Connection, key: &[u8; 32], id: &str, input: &ItemInput) -> Result<ItemSummary, VaultError>`, `vault::repository::delete_item(conn: &Connection, id: &str) -> Result<(), VaultError>`, `vault::repository::toggle_favorite(conn: &Connection, id: &str) -> Result<ItemSummary, VaultError>`.

- [ ] **Step 1: Update the import line for `ItemInput`**

Change:

```rust
use crate::vault::model::{ItemDetail, ItemSummary, NewItemInput};
```

to:

```rust
use crate::vault::model::{ItemDetail, ItemInput, ItemSummary, NewItemInput};
```

- [ ] **Step 2: Write the failing tests — add to `item_tests` module**

```rust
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
    fn toggle_favorite_flips_state() {
        let (conn, key) = setup_with_key();
        let summary = insert_item(&conn, &key, &sample_input()).unwrap();
        assert!(!summary.favorite);

        let updated = toggle_favorite(&conn, &summary.id).unwrap();
        assert!(updated.favorite);

        let updated2 = toggle_favorite(&conn, &summary.id).unwrap();
        assert!(!updated2.favorite);
    }
```

- [ ] **Step 3: Run to verify failure**

```bash
cd src-tauri && cargo test vault::repository::item_tests -- --nocapture
```

Expected: FAIL — `update_item`, `delete_item`, `toggle_favorite` not found.

- [ ] **Step 4: Add the implementation to `src-tauri/src/vault/repository.rs`**

```rust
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
```

- [ ] **Step 5: Run the tests to verify they pass**

```bash
cd src-tauri && cargo test vault::repository -- --nocapture
```

Expected: all `vault::repository` tests pass (14 total across Tasks 7–10).

- [ ] **Step 6: Commit**

```bash
git add src-tauri/src/vault/repository.rs
git commit -m "feat(vault): add item update, delete, and favorite toggle"
```

---

### Task 11: `commands` — auth commands, wired into `lib.rs`

**Files:**
- Create: `src-tauri/src/commands/mod.rs`
- Create: `src-tauri/src/commands/vault_commands.rs`
- Modify: `src-tauri/src/lib.rs`

**Interfaces:**

- Consumes: `vault::session::{VaultSession, SessionState, new_session_state}` (Task 5), `vault::repository::{vault_meta_exists, create_vault_meta, verify_password_and_derive_key}` (Task 7), `vault::VaultError` (Task 3).
- Produces: Tauri commands `vault_exists`, `create_vault`, `unlock_vault`, `lock_vault`, registered in `lib.rs`.

- [ ] **Step 1: Write `src-tauri/src/commands/vault_commands.rs`**

```rust
use std::path::PathBuf;

use rusqlite::Connection;
use tauri::{Manager, State};
use zeroize::Zeroize;

use crate::vault::repository;
use crate::vault::schema;
use crate::vault::session::{SessionState, VaultSession};
use crate::vault::VaultError;

fn vault_db_path(app: &tauri::AppHandle) -> Result<PathBuf, VaultError> {
    let dir = app.path().app_data_dir().map_err(|e| VaultError::Io(e.to_string()))?;
    std::fs::create_dir_all(&dir)?;
    Ok(dir.join("vault.db"))
}

#[tauri::command]
pub fn vault_exists(app: tauri::AppHandle) -> Result<bool, VaultError> {
    let path = vault_db_path(&app)?;
    if !path.exists() {
        return Ok(false);
    }
    let conn = Connection::open(&path)?;
    repository::vault_meta_exists(&conn)
}

#[tauri::command]
pub fn create_vault(
    app: tauri::AppHandle,
    state: State<SessionState>,
    master_password: String,
) -> Result<(), VaultError> {
    let path = vault_db_path(&app)?;
    let conn = Connection::open(&path)?;
    schema::initialize_schema(&conn)?;
    if repository::vault_meta_exists(&conn)? {
        return Err(VaultError::AlreadyExists);
    }
    let key = repository::create_vault_meta(&conn, &master_password)?;
    let mut guard = state.lock().unwrap();
    *guard = Some(VaultSession { key: key.into(), conn });
    Ok(())
}

#[tauri::command]
pub fn unlock_vault(
    app: tauri::AppHandle,
    state: State<SessionState>,
    master_password: String,
) -> Result<(), VaultError> {
    let path = vault_db_path(&app)?;
    let conn = Connection::open(&path)?;
    let key = repository::verify_password_and_derive_key(&conn, &master_password)?;
    let mut guard = state.lock().unwrap();
    *guard = Some(VaultSession { key: key.into(), conn });
    Ok(())
}

#[tauri::command]
pub fn lock_vault(state: State<SessionState>) -> Result<(), VaultError> {
    let mut guard = state.lock().unwrap();
    if let Some(mut session) = guard.take() {
        session.key.zeroize();
    }
    Ok(())
}
```

`key.into()` relies on `Zeroizing<[u8; 32]>: From<[u8; 32]>`, which the `zeroize` crate provides — no extra import needed beyond what's already in `session.rs`.

- [ ] **Step 2: Write `src-tauri/src/commands/mod.rs`**

```rust
mod vault_commands;

pub use vault_commands::*;
```

- [ ] **Step 3: Rewrite `src-tauri/src/lib.rs`**

Replace the entire file with:

```rust
mod commands;
mod crypto;
mod vault;

use vault::session::new_session_state;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(new_session_state())
        .invoke_handler(tauri::generate_handler![
            commands::vault_exists,
            commands::create_vault,
            commands::unlock_vault,
            commands::lock_vault,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
```

This removes the scaffold's `greet` command — it's dead code now that real commands exist, and nothing in the frontend calls it anymore (confirmed in Task 21's cleanup pass).

- [ ] **Step 4: Verify the whole crate builds**

```bash
cd src-tauri && cargo build
```

Expected: builds with no errors (warnings about unused `PathBuf` import etc. are fine to leave for now — they'll resolve as later tasks add more commands).

- [ ] **Step 5: Run the full test suite to confirm nothing broke**

```bash
cd src-tauri && cargo test
```

Expected: all tests from Tasks 1–10 still pass.

- [ ] **Step 6: Commit**

```bash
git add src-tauri/src/commands src-tauri/src/lib.rs
git commit -m "feat(commands): wire up vault create/unlock/lock commands"
```

---

### Task 12: `commands` — item commands, wired into `lib.rs`

**Files:**
- Modify: `src-tauri/src/commands/vault_commands.rs`
- Modify: `src-tauri/src/lib.rs`

**Interfaces:**

- Consumes: `vault::repository::{list_item_summaries, get_item_detail, reveal_password, insert_item, update_item, delete_item, toggle_favorite}` (Tasks 8–10), `vault::model::{ItemSummary, ItemDetail, NewItemInput, ItemInput}` (Task 6).
- Produces: Tauri commands `list_items`, `get_item`, `reveal_password`, `create_item`, `update_item`, `delete_item`, `toggle_favorite`, registered in `lib.rs`.

- [ ] **Step 1: Add the session-guard helper and item commands to `src-tauri/src/commands/vault_commands.rs`**

Add this import to the top of the file:

```rust
use crate::vault::model::{ItemDetail, ItemInput, ItemSummary, NewItemInput};
```

Add below the existing `lock_vault` command:

```rust
fn with_session<T>(
    state: &State<SessionState>,
    f: impl FnOnce(&VaultSession) -> Result<T, VaultError>,
) -> Result<T, VaultError> {
    let guard = state.lock().unwrap();
    match guard.as_ref() {
        Some(session) => f(session),
        None => Err(VaultError::Locked),
    }
}

#[tauri::command]
pub fn list_items(state: State<SessionState>) -> Result<Vec<ItemSummary>, VaultError> {
    with_session(&state, |session| repository::list_item_summaries(&session.conn))
}

#[tauri::command]
pub fn get_item(state: State<SessionState>, id: String) -> Result<ItemDetail, VaultError> {
    with_session(&state, |session| {
        repository::get_item_detail(&session.conn, &session.key, &id)
    })
}

#[tauri::command]
pub fn reveal_password(state: State<SessionState>, id: String) -> Result<String, VaultError> {
    with_session(&state, |session| {
        repository::reveal_password(&session.conn, &session.key, &id)
    })
}

#[tauri::command]
pub fn create_item(
    state: State<SessionState>,
    input: NewItemInput,
) -> Result<ItemSummary, VaultError> {
    with_session(&state, |session| {
        repository::insert_item(&session.conn, &session.key, &input)
    })
}

#[tauri::command]
pub fn update_item(
    state: State<SessionState>,
    id: String,
    input: ItemInput,
) -> Result<ItemSummary, VaultError> {
    with_session(&state, |session| {
        repository::update_item(&session.conn, &session.key, &id, &input)
    })
}

#[tauri::command]
pub fn delete_item(state: State<SessionState>, id: String) -> Result<(), VaultError> {
    with_session(&state, |session| repository::delete_item(&session.conn, &id))
}

#[tauri::command]
pub fn toggle_favorite(state: State<SessionState>, id: String) -> Result<ItemSummary, VaultError> {
    with_session(&state, |session| repository::toggle_favorite(&session.conn, &id))
}
```

- [ ] **Step 2: Register the new commands in `src-tauri/src/lib.rs`**

Update the `invoke_handler` call:

```rust
        .invoke_handler(tauri::generate_handler![
            commands::vault_exists,
            commands::create_vault,
            commands::unlock_vault,
            commands::lock_vault,
            commands::list_items,
            commands::get_item,
            commands::reveal_password,
            commands::create_item,
            commands::update_item,
            commands::delete_item,
            commands::toggle_favorite,
        ])
```

- [ ] **Step 3: Verify the whole crate builds**

```bash
cd src-tauri && cargo build
```

Expected: builds with no errors.

- [ ] **Step 4: Run the full test suite**

```bash
cd src-tauri && cargo test
```

Expected: all tests from Tasks 1–10 still pass (commands themselves aren't unit tested here — they're thin wrappers already covered by the repository tests; end-to-end behavior is verified manually in Task 21 against the running app).

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/commands/vault_commands.rs src-tauri/src/lib.rs
git commit -m "feat(commands): wire up item CRUD commands"
```

---

### Task 13: Frontend types + `services/vault.ts`

**Files:**

- Modify: `src/types.ts`
- Create: `src/services/vault.ts`
- Delete: `src/data/mockVault.ts` (deferred to Task 21 — other tasks still reference it until `VaultView` is rewired in Task 20; deleting now would break the build)

**Interfaces:**

- Produces: types `ItemSummary`, `ItemDetail`, `NewItemInput`, `ItemInput`, `VaultErrorKind`, `VaultError` (replacing `LoginItem`); `vaultService` object with methods `exists`, `create`, `unlock`, `lock`, `listItems`, `getItem`, `revealPassword`, `createItem`, `updateItem`, `deleteItem`, `toggleFavorite`; `isVaultError(e: unknown): e is VaultError`.

- [ ] **Step 1: Rewrite `src/types.ts`**

```typescript
// Shared domain types for the UI.

export type Section = "vault" | "generator" | "health" | "settings";

export type Theme = "light" | "dark";

export type VaultCategory =
  | "Personal"
  | "Work"
  | "Finance"
  | "Shopping"
  | "Gaming";

/** Plaintext-only fields — safe to list/search/sort without decrypting anything. */
export interface ItemSummary {
  id: string;
  title: string;
  website: string | null;
  category: string;
  tags: string[];
  favorite: boolean;
  createdAt: string;
  modifiedAt: string;
}

/** Adds the fields that require decryption. Password is deliberately excluded
 * here — it's only decrypted on explicit reveal, via `vaultService.revealPassword`. */
export interface ItemDetail extends ItemSummary {
  username: string | null;
  email: string | null;
  notes: string | null;
}

export interface NewItemInput {
  title: string;
  website: string | null;
  category: VaultCategory;
  tags: string[];
  username: string | null;
  email: string | null;
  password: string;
  notes: string | null;
}

export interface ItemInput {
  title: string;
  website: string | null;
  category: VaultCategory;
  tags: string[];
  favorite: boolean;
  username: string | null;
  email: string | null;
  /** null = keep the existing password unchanged. */
  password: string | null;
  notes: string | null;
}

export type VaultErrorKind =
  | "Locked"
  | "WrongPassword"
  | "AlreadyExists"
  | "NotFound"
  | "Io"
  | "Db"
  | "Crypto";

export interface VaultError {
  kind: VaultErrorKind;
  message?: string;
}
```

This removes the old `LoginItem` interface entirely — every remaining consumer of `LoginItem` is rewired in Tasks 15–20.

- [ ] **Step 2: Write `src/services/vault.ts`**

```typescript
import { invoke } from "@tauri-apps/api/core";
import type {
  ItemDetail,
  ItemInput,
  ItemSummary,
  NewItemInput,
  VaultError,
} from "../types";

/** Type guard for the structured errors Tauri commands reject with. */
export function isVaultError(e: unknown): e is VaultError {
  return typeof e === "object" && e !== null && "kind" in e;
}

export const vaultService = {
  exists: () => invoke<boolean>("vault_exists"),
  create: (masterPassword: string) =>
    invoke<void>("create_vault", { masterPassword }),
  unlock: (masterPassword: string) =>
    invoke<void>("unlock_vault", { masterPassword }),
  lock: () => invoke<void>("lock_vault"),

  listItems: () => invoke<ItemSummary[]>("list_items"),
  getItem: (id: string) => invoke<ItemDetail>("get_item", { id }),
  revealPassword: (id: string) => invoke<string>("reveal_password", { id }),
  createItem: (input: NewItemInput) =>
    invoke<ItemSummary>("create_item", { input }),
  updateItem: (id: string, input: ItemInput) =>
    invoke<ItemSummary>("update_item", { id, input }),
  deleteItem: (id: string) => invoke<void>("delete_item", { id }),
  toggleFavorite: (id: string) =>
    invoke<ItemSummary>("toggle_favorite", { id }),
};
```

- [ ] **Step 3: Type-check**

```bash
pnpm exec tsc --noEmit
```

Expected: FAILS at this point — every file that imports `LoginItem` from `types.ts` (mockVault.ts, VaultList.tsx, VaultDetail.tsx, VaultView.tsx) will error, since that type no longer exists. This is expected; those files are fixed in Tasks 15, 18, 20, 21. Confirm the errors are exactly "`LoginItem` has no exported member" style errors and nothing else — if there's a different, unrelated error, stop and investigate before continuing.

- [ ] **Step 4: Commit**

```bash
git add src/types.ts src/services/vault.ts
git commit -m "feat(frontend): add real vault types and Tauri service wrapper"
```

The frontend will not compile cleanly again until Task 20 is complete — that's expected for a refactor of this shape and is called out at each intermediate task.

---

### Task 14: Zustand store refactor — `vaultStatus`

**Files:**

- Modify: `src/store/useAppStore.ts`

**Interfaces:**

- Consumes: `vaultService` (Task 13).
- Produces: `useAppStore` state field `vaultStatus: "checking" | "no-vault" | "locked" | "unlocked"` (replacing the old `locked: boolean`), actions `checkVault(): Promise<void>`, `createVault(masterPassword: string): Promise<void>`, `unlock(masterPassword: string): Promise<void>` (now async, throws on failure instead of returning `false`), `lock(): Promise<void>` (now async). All other fields (`activeSection`, `selectedItemId`, `theme`, `toasts`, `setSection`, `selectItem`, `toggleTheme`, `setTheme`, `pushToast`, `dismissToast`) are unchanged.

- [ ] **Step 1: Rewrite `src/store/useAppStore.ts`**

```typescript
import { create } from "zustand";
import type { Section, Theme } from "../types";
import { vaultService } from "../services/vault";

const THEME_KEY = "mypsswds.theme";

export interface Toast {
  id: number;
  message: string;
}

let toastSeq = 0;

function readInitialTheme(): Theme {
  const saved = localStorage.getItem(THEME_KEY);
  if (saved === "light" || saved === "dark") return saved;
  const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  return prefersDark ? "dark" : "light";
}

/** Apply the theme to the document root so the CSS variables switch. */
export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}

export type VaultStatus = "checking" | "no-vault" | "locked" | "unlocked";

interface AppState {
  vaultStatus: VaultStatus;
  activeSection: Section;
  selectedItemId: string | null;
  theme: Theme;
  toasts: Toast[];

  // --- vault lifecycle ---
  checkVault: () => Promise<void>;
  createVault: (masterPassword: string) => Promise<void>;
  unlock: (masterPassword: string) => Promise<void>;
  lock: () => Promise<void>;

  // --- navigation ---
  setSection: (section: Section) => void;
  selectItem: (id: string | null) => void;

  // --- theme ---
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;

  // --- toasts ---
  pushToast: (message: string) => void;
  dismissToast: (id: number) => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  vaultStatus: "checking",
  activeSection: "vault",
  selectedItemId: null,
  theme: readInitialTheme(),
  toasts: [],

  checkVault: async () => {
    const exists = await vaultService.exists();
    set({ vaultStatus: exists ? "locked" : "no-vault" });
  },

  createVault: async (masterPassword) => {
    await vaultService.create(masterPassword);
    set({ vaultStatus: "unlocked" });
  },

  unlock: async (masterPassword) => {
    await vaultService.unlock(masterPassword);
    set({ vaultStatus: "unlocked" });
  },

  lock: async () => {
    await vaultService.lock();
    set({ vaultStatus: "locked", selectedItemId: null });
  },

  setSection: (section) => set({ activeSection: section }),
  selectItem: (id) => set({ selectedItemId: id }),

  toggleTheme: () => {
    const next: Theme = get().theme === "dark" ? "light" : "dark";
    get().setTheme(next);
  },

  setTheme: (theme) => {
    localStorage.setItem(THEME_KEY, theme);
    applyTheme(theme);
    set({ theme });
  },

  pushToast: (message) => {
    const id = ++toastSeq;
    set((s) => ({ toasts: [...s.toasts, { id, message }] }));
    setTimeout(() => get().dismissToast(id), 2600);
  },

  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
```

- [ ] **Step 2: Type-check**

```bash
pnpm exec tsc --noEmit
```

Expected: still fails — `LockScreen.tsx` calls the old synchronous `unlock` signature (`unlock(value): boolean`), which no longer matches. This is fixed in Task 16. Confirm the new errors are in `LockScreen.tsx` and the previously-noted `LoginItem` files only.

- [ ] **Step 3: Commit**

```bash
git add src/store/useAppStore.ts
git commit -m "feat(frontend): refactor store to async vaultStatus lifecycle"
```

---

### Task 15: `VaultSetup` screen + `App.tsx` three-way gate

**Files:**

- Create: `src/components/VaultSetup.tsx`
- Modify: `src/App.tsx`

**Interfaces:**

- Consumes: `useAppStore` fields `vaultStatus`, `checkVault`, `createVault` (Task 14), `isVaultError` (Task 13).
- Produces: `VaultSetup` component (default export not used — named export, matching existing `LockScreen` convention).

- [ ] **Step 1: Write `src/components/VaultSetup.tsx`**

```typescript
import { useState } from "react";
import { ShieldCheck, Lock, Eye, EyeOff, AlertTriangle } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { isVaultError } from "../services/vault";

const MIN_LENGTH = 8;

export function VaultSetup() {
  const createVault = useAppStore((s) => s.createVault);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const tooShort = password.length > 0 && password.length < MIN_LENGTH;
  const mismatch = confirm.length > 0 && password !== confirm;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < MIN_LENGTH) {
      setError(`Master password must be at least ${MIN_LENGTH} characters.`);
      return;
    }
    if (password !== confirm) {
      setError("Passwords don't match.");
      return;
    }
    setSubmitting(true);
    try {
      await createVault(password);
    } catch (err) {
      setError(
        isVaultError(err)
          ? `Couldn't create vault (${err.kind}).`
          : "Couldn't create vault.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex h-full w-full items-center justify-center bg-bg px-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-2xl border border-border bg-surface p-8 shadow-xl"
      >
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <ShieldCheck size={30} />
          </div>
          <h1 className="text-xl font-semibold">Create your vault</h1>
          <p className="mt-1 text-sm text-muted">
            Choose a master password to encrypt it
          </p>
        </div>

        <label className="mb-2 block text-xs font-medium text-muted">
          Master password
        </label>
        <div className="relative">
          <Lock
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            type={show ? "text" : "password"}
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 8 characters"
            className="w-full rounded-lg border border-border bg-surface-2 py-2.5 pl-9 pr-10 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/30"
          />
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            aria-label={show ? "Hide password" : "Show password"}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-muted transition hover:bg-surface hover:text-text"
          >
            {show ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
        {tooShort && (
          <p className="mt-1.5 text-xs text-warning">
            At least {MIN_LENGTH} characters.
          </p>
        )}

        <label className="mb-2 mt-4 block text-xs font-medium text-muted">
          Confirm password
        </label>
        <input
          type={show ? "text" : "password"}
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          placeholder="Repeat password"
          className="w-full rounded-lg border border-border bg-surface-2 px-3 py-2.5 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/30"
        />
        {mismatch && (
          <p className="mt-1.5 text-xs text-danger">Passwords don't match.</p>
        )}

        {error && <p className="mt-3 text-xs text-danger">{error}</p>}

        <button
          type="submit"
          disabled={submitting}
          className="mt-5 w-full rounded-lg bg-primary py-2.5 text-sm font-medium text-primary-fg transition hover:opacity-90 active:opacity-80 disabled:opacity-50"
        >
          {submitting ? "Creating vault…" : "Create vault"}
        </button>

        <p className="mt-5 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-[11px] leading-relaxed text-warning">
          <AlertTriangle size={13} className="mt-0.5 shrink-0" />
          There's no password recovery. If you forget your master password,
          your vault can't be decrypted.
        </p>
      </form>
    </div>
  );
}
```

- [ ] **Step 2: Rewrite `src/App.tsx`**

```typescript
import { useEffect } from "react";
import { useAppStore } from "./store/useAppStore";
import { VaultSetup } from "./components/VaultSetup";
import { LockScreen } from "./components/LockScreen";
import { AppShell } from "./components/AppShell";

function App() {
  const vaultStatus = useAppStore((s) => s.vaultStatus);
  const checkVault = useAppStore((s) => s.checkVault);

  useEffect(() => {
    checkVault();
  }, [checkVault]);

  if (vaultStatus === "checking") {
    return (
      <div className="flex h-full w-full items-center justify-center bg-bg text-sm text-muted">
        Loading vault…
      </div>
    );
  }
  if (vaultStatus === "no-vault") return <VaultSetup />;
  if (vaultStatus === "locked") return <LockScreen />;
  return <AppShell />;
}

export default App;
```

- [ ] **Step 3: Type-check**

```bash
pnpm exec tsc --noEmit
```

Expected: still fails on `LockScreen.tsx` (Task 16) and the remaining `LoginItem` consumers (Tasks 18, 20, 21) — no new errors from `App.tsx` or `VaultSetup.tsx` themselves.

- [ ] **Step 4: Commit**

```bash
git add src/components/VaultSetup.tsx src/App.tsx
git commit -m "feat(frontend): add vault setup screen and three-way app gate"
```

---

### Task 16: `LockScreen` real unlock wiring

**Files:**

- Modify: `src/components/LockScreen.tsx`

**Interfaces:**

- Consumes: `useAppStore` field `unlock` (now `(masterPassword: string) => Promise<void>`, Task 14), `isVaultError` (Task 13).

- [ ] **Step 1: Rewrite `src/components/LockScreen.tsx`**

```typescript
import { useState } from "react";
import { ShieldCheck, Lock, Eye, EyeOff } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { isVaultError } from "../services/vault";

export function LockScreen() {
  const unlock = useAppStore((s) => s.unlock);
  const [value, setValue] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await unlock(value);
    } catch (err) {
      setError(
        isVaultError(err) && err.kind === "WrongPassword"
          ? "Incorrect master password."
          : "Couldn't unlock the vault.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex h-full w-full items-center justify-center bg-bg px-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-2xl border border-border bg-surface p-8 shadow-xl"
      >
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <ShieldCheck size={30} />
          </div>
          <h1 className="text-xl font-semibold">myPsswds</h1>
          <p className="mt-1 text-sm text-muted">
            Enter your master password to unlock
          </p>
        </div>

        <label className="mb-2 block text-xs font-medium text-muted">
          Master password
        </label>
        <div className="relative">
          <Lock
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            type={show ? "text" : "password"}
            autoFocus
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setError(null);
            }}
            placeholder="••••••••••••"
            className="w-full rounded-lg border border-border bg-surface-2 py-2.5 pl-9 pr-10 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/30"
          />
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            aria-label={show ? "Hide password" : "Show password"}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-muted transition hover:bg-surface hover:text-text"
          >
            {show ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>

        {error && <p className="mt-2 text-xs text-danger">{error}</p>}

        <button
          type="submit"
          disabled={submitting}
          className="mt-5 w-full rounded-lg bg-primary py-2.5 text-sm font-medium text-primary-fg transition hover:opacity-90 active:opacity-80 disabled:opacity-50"
        >
          {submitting ? "Unlocking…" : "Unlock"}
        </button>
      </form>
    </div>
  );
}
```

This drops the old "Demo shell — authentication is stubbed" warning box — unlock is real now.

- [ ] **Step 2: Type-check**

```bash
pnpm exec tsc --noEmit
```

Expected: still fails only on the `LoginItem` consumers not yet rewired (`src/data/mockVault.ts`, `src/features/vault/VaultList.tsx`, `src/features/vault/VaultDetail.tsx`, `src/features/vault/VaultView.tsx`, `src/features/vault/VaultToolbar.tsx`). Confirm `LockScreen.tsx` and `App.tsx` no longer appear in the error list.

- [ ] **Step 3: Commit**

```bash
git add src/components/LockScreen.tsx
git commit -m "feat(frontend): wire LockScreen to real unlock_vault command"
```

---

### Task 17: `ui/ConfirmDialog` primitive

**Files:**

- Create: `src/components/ui/ConfirmDialog.tsx`

**Interfaces:**

- Consumes: `Button` (existing primitive).
- Produces: `ConfirmDialog` component, props `{ title: string; body: string; confirmLabel: string; danger?: boolean; onConfirm: () => void; onCancel: () => void }`.

- [ ] **Step 1: Write `src/components/ui/ConfirmDialog.tsx`**

```typescript
import { AlertTriangle } from "lucide-react";
import { Button } from "./Button";

interface ConfirmDialogProps {
  title: string;
  body: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Modal confirmation for destructive or otherwise non-trivial actions. */
export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  danger,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-overlay)] px-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-border bg-surface p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className={`mb-3 flex h-10 w-10 items-center justify-center rounded-xl ${
            danger ? "bg-danger/10 text-danger" : "bg-primary/10 text-primary"
          }`}
        >
          <AlertTriangle size={20} />
        </div>
        <h2 id="confirm-dialog-title" className="text-base font-semibold">
          {title}
        </h2>
        <p className="mt-1.5 text-sm text-muted">{body}</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            variant={danger ? "danger" : "primary"}
            size="sm"
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Type-check**

```bash
pnpm exec tsc --noEmit
```

Expected: no new errors introduced by this file; existing errors from unrewired `LoginItem` consumers remain (Tasks 18, 20, 21 not yet done).

- [ ] **Step 3: Commit**

```bash
git add src/components/ui/ConfirmDialog.tsx
git commit -m "feat(ui): add ConfirmDialog primitive"
```

---

### Task 18: `VaultList` + `VaultToolbar` — real item shape

**Files:**

- Modify: `src/features/vault/VaultList.tsx`
- Modify: `src/features/vault/VaultToolbar.tsx`

**Interfaces:**

- Consumes: `ItemSummary` (Task 13).
- Produces: `VaultList` now takes `items: ItemSummary[]` (was `LoginItem[]`); `VaultToolbar` now takes an `onNewEntry: () => void` prop and calls it from the "New Entry" button instead of leaving it disabled.

- [ ] **Step 1: Rewrite `src/features/vault/VaultList.tsx`**

```typescript
import { Star, ShieldCheck } from "lucide-react";
import { SearchBar } from "../../components/ui/SearchBar";
import { Avatar } from "../../components/ui/Avatar";
import { Badge } from "../../components/ui/Badge";
import { formatRelative } from "../../utils/time";
import type { ItemSummary } from "../../types";

interface VaultListProps {
  items: ItemSummary[];
  query: string;
  onQueryChange: (q: string) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

export function VaultList({
  items,
  query,
  onQueryChange,
  selectedId,
  onSelect,
}: VaultListProps) {
  return (
    <div className="flex w-80 shrink-0 flex-col border-r border-border">
      <div className="border-b border-border p-3">
        <SearchBar
          value={query}
          onChange={onQueryChange}
          placeholder="Search vault…"
        />
      </div>

      <div className="flex items-center justify-between px-4 py-2 text-[11px] uppercase tracking-wide text-muted">
        <span>{items.length} entries</span>
      </div>

      <ul className="flex-1 overflow-y-auto px-2 pb-2">
        {items.length === 0 ? (
          <li className="px-3 py-10 text-center text-sm text-muted">
            {query
              ? `No entries match "${query}".`
              : "No entries yet. Create your first one."}
          </li>
        ) : (
          items.map((item) => (
            <VaultListItem
              key={item.id}
              item={item}
              active={item.id === selectedId}
              onClick={() => onSelect(item.id)}
            />
          ))
        )}
      </ul>
    </div>
  );
}

function VaultListItem({
  item,
  active,
  onClick,
}: {
  item: ItemSummary;
  active: boolean;
  onClick: () => void;
}) {
  const has2fa = item.tags.includes("2fa");

  return (
    <li>
      <button
        onClick={onClick}
        aria-current={active}
        className={[
          "mb-1 flex w-full items-center gap-3 rounded-lg px-2.5 py-2.5 text-left transition",
          active ? "bg-primary/10" : "hover:bg-surface-2",
        ].join(" ")}
      >
        <Avatar name={item.title} size="md" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-sm font-medium">{item.title}</span>
            {item.favorite && (
              <Star size={12} className="shrink-0 fill-warning text-warning" />
            )}
            {has2fa && (
              <ShieldCheck size={12} className="shrink-0 text-success" />
            )}
          </div>
          {/* Username is encrypted and not part of ItemSummary — showing it here
              would require decrypting every row just to render the list, which
              defeats the point of the plaintext/encrypted field split. Website
              is plaintext and a reasonable substitute subtitle. */}
          <div className="truncate text-xs text-muted">
            {item.website || item.category}
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            <Badge tone="neutral">{item.category}</Badge>
            <span className="truncate text-[11px] text-muted">
              {formatRelative(item.modifiedAt)}
            </span>
          </div>
        </div>
      </button>
    </li>
  );
}
```

- [ ] **Step 2: Rewrite `src/features/vault/VaultToolbar.tsx`**

```typescript
import { Plus, Download, Upload, Wand2, Lock } from "lucide-react";
import { Button } from "../../components/ui/Button";
import {
  Toolbar,
  ToolbarDivider,
  ToolbarSpacer,
} from "../../components/ui/Toolbar";
import { useAppStore } from "../../store/useAppStore";

interface VaultToolbarProps {
  onNewEntry: () => void;
}

/**
 * Vault action toolbar. New Entry, Generator and Lock are functional; Import
 * and Export need file-handling work that's out of scope for this slice.
 */
export function VaultToolbar({ onNewEntry }: VaultToolbarProps) {
  const setSection = useAppStore((s) => s.setSection);
  const lock = useAppStore((s) => s.lock);

  return (
    <Toolbar>
      <Button variant="primary" icon={<Plus size={15} />} onClick={onNewEntry}>
        New Entry
      </Button>
      <Button variant="ghost" size="sm" icon={<Upload size={15} />} disabled>
        Import
      </Button>
      <Button variant="ghost" size="sm" icon={<Download size={15} />} disabled>
        Export
      </Button>
      <ToolbarDivider />
      <Button
        variant="ghost"
        size="sm"
        icon={<Wand2 size={15} />}
        onClick={() => setSection("generator")}
      >
        Generator
      </Button>
      <ToolbarSpacer />
      <Button
        variant="ghost"
        size="sm"
        icon={<Lock size={15} />}
        onClick={() => lock()}
      >
        Lock
      </Button>
    </Toolbar>
  );
}
```

- [ ] **Step 3: Type-check**

```bash
pnpm exec tsc --noEmit
```

Expected: `VaultList.tsx` and `VaultToolbar.tsx` no longer error. Remaining errors are in `VaultView.tsx` (doesn't yet pass `onNewEntry` or the new `items` shape — fixed in Task 20) and `VaultDetail.tsx`/`mockVault.ts` (Tasks 20–21).

- [ ] **Step 4: Commit**

```bash
git add src/features/vault/VaultList.tsx src/features/vault/VaultToolbar.tsx
git commit -m "feat(frontend): update vault list and toolbar for real item shape"
```

---

### Task 19: `ItemForm` — create/edit

**Files:**

- Create: `src/features/vault/ItemForm.tsx`

**Interfaces:**

- Consumes: `vaultService.createItem`, `vaultService.updateItem` (Task 13), `ItemDetail`, `ItemSummary`, `VaultCategory` (Task 13).
- Produces: `ItemForm` component, props `{ mode: "create" | "edit"; initial: ItemDetail | null; onClose: () => void; onSaved: (summary: ItemSummary) => void }`.

- [ ] **Step 1: Write `src/features/vault/ItemForm.tsx`**

```typescript
import { useState } from "react";
import { X, Eye, EyeOff } from "lucide-react";
import { Button } from "../../components/ui/Button";
import { useAppStore } from "../../store/useAppStore";
import { vaultService } from "../../services/vault";
import type { ItemDetail, ItemSummary, VaultCategory } from "../../types";

const CATEGORIES: VaultCategory[] = [
  "Personal",
  "Work",
  "Finance",
  "Shopping",
  "Gaming",
];

const inputClass =
  "w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/30";

interface ItemFormProps {
  mode: "create" | "edit";
  initial: ItemDetail | null;
  onClose: () => void;
  onSaved: (summary: ItemSummary) => void;
}

export function ItemForm({ mode, initial, onClose, onSaved }: ItemFormProps) {
  const pushToast = useAppStore((s) => s.pushToast);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [website, setWebsite] = useState(initial?.website ?? "");
  const [category, setCategory] = useState<VaultCategory>(
    (initial?.category as VaultCategory) ?? "Personal",
  );
  const [username, setUsername] = useState(initial?.username ?? "");
  const [email, setEmail] = useState(initial?.email ?? "");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [tags, setTags] = useState(initial?.tags.join(", ") ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const passwordRequired = mode === "create";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError("Title is required.");
      return;
    }
    if (passwordRequired && !password) {
      setError("Password is required.");
      return;
    }

    setSaving(true);
    const tagList = tags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    try {
      let summary: ItemSummary;
      if (mode === "create") {
        summary = await vaultService.createItem({
          title: title.trim(),
          website: website.trim() || null,
          category,
          tags: tagList,
          username: username.trim() || null,
          email: email.trim() || null,
          password,
          notes: notes.trim() || null,
        });
        pushToast("Entry created.");
      } else {
        summary = await vaultService.updateItem(initial!.id, {
          title: title.trim(),
          website: website.trim() || null,
          category,
          tags: tagList,
          favorite: initial!.favorite,
          username: username.trim() || null,
          email: email.trim() || null,
          password: password || null,
          notes: notes.trim() || null,
        });
        pushToast("Entry updated.");
      }
      onSaved(summary);
    } catch {
      setError("Couldn't save this entry.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-overlay)] px-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-surface p-6 shadow-xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">
            {mode === "create" ? "New entry" : "Edit entry"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-text"
          >
            <X size={16} />
          </button>
        </div>

        <div className="space-y-3">
          <Field label="Title">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={inputClass}
              autoFocus
            />
          </Field>
          <Field label="Website">
            <input
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              className={inputClass}
              placeholder="example.com"
            />
          </Field>
          <Field label="Category">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as VaultCategory)}
              className={inputClass}
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Username">
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className={inputClass}
            />
          </Field>
          <Field label="Email">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={inputClass}
            />
          </Field>
          <Field
            label={
              mode === "create"
                ? "Password"
                : "Password (leave blank to keep current)"
            }
          >
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`${inputClass} pr-9`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted hover:bg-surface-2 hover:text-text"
              >
                {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </Field>
          <Field label="Notes">
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              className={inputClass}
            />
          </Field>
          <Field label="Tags (comma separated)">
            <input
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              className={inputClass}
              placeholder="work, 2fa"
            />
          </Field>
        </div>

        {error && <p className="mt-3 text-xs text-danger">{error}</p>}

        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm" disabled={saving}>
            {saving ? "Saving…" : mode === "create" ? "Create entry" : "Save changes"}
          </Button>
        </div>
      </form>
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-muted">
        {label}
      </span>
      {children}
    </label>
  );
}
```

The edit-mode password field uses `password || null` — not a sentinel string — because `ItemInput.password` is `string | null` where `null` means "keep existing password" (see Task 6). Sending a placeholder string here would silently overwrite the real password with that literal text; this was caught and fixed during plan-writing, not left as a footgun.

- [ ] **Step 2: Type-check**

```bash
pnpm exec tsc --noEmit
```

Expected: `ItemForm.tsx` itself introduces no errors (it isn't imported anywhere yet, so it can't cause new failures — it's wired into `VaultView.tsx` in Task 20). Existing errors from `VaultDetail.tsx`, `VaultView.tsx`, and `mockVault.ts` remain.

- [ ] **Step 3: Commit**

```bash
git add src/features/vault/ItemForm.tsx
git commit -m "feat(frontend): add create/edit item form"
```

---

### Task 20: `VaultDetail` rewire + `VaultView` orchestration

**Files:**

- Modify: `src/features/vault/VaultDetail.tsx`
- Modify: `src/features/vault/VaultView.tsx`

**Interfaces:**

- Consumes: `ItemDetail` (Task 13), `vaultService.revealPassword/deleteItem/toggleFavorite/getItem/listItems` (Task 13), `ConfirmDialog` (Task 17), `ItemForm` (Task 19), `VaultList`/`VaultToolbar` (Task 18).
- Produces: `VaultDetail` now takes `{ item: ItemDetail; onEdit: () => void; onDelete: () => void; onToggleFavorite: () => void }` (was `{ item: LoginItem }`); `VaultView` owns all vault data fetching/mutation and renders the create/edit form.

- [ ] **Step 1: Rewrite `src/features/vault/VaultDetail.tsx`**

```typescript
import { useState } from "react";
import {
  Globe,
  User,
  Mail,
  KeyRound,
  Eye,
  EyeOff,
  Copy,
  ExternalLink,
  Send,
  RefreshCw,
  History,
  Star,
  Pencil,
  CopyPlus,
  FolderInput,
  Trash2,
  Tag,
  Clock,
  Paperclip,
  QrCode,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  InformationCard,
  CardAction,
} from "../../components/ui/InformationCard";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Avatar } from "../../components/ui/Avatar";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { useAppStore } from "../../store/useAppStore";
import { vaultService } from "../../services/vault";
import { formatDate } from "../../utils/time";
import type { ItemDetail } from "../../types";

const COPY_HINT = "Copy is preview-only until secure clipboard handling lands.";

interface VaultDetailProps {
  item: ItemDetail;
  onEdit: () => void;
  onDelete: () => void;
  onToggleFavorite: () => void;
}

export function VaultDetail({
  item,
  onEdit,
  onDelete,
  onToggleFavorite,
}: VaultDetailProps) {
  const pushToast = useAppStore((s) => s.pushToast);
  const [revealedPassword, setRevealedPassword] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const copy = () => pushToast(COPY_HINT);

  async function handleToggleReveal() {
    if (revealedPassword !== null) {
      setRevealedPassword(null);
      return;
    }
    setRevealing(true);
    try {
      const pw = await vaultService.revealPassword(item.id);
      setRevealedPassword(pw);
    } catch {
      pushToast("Couldn't reveal password.");
    } finally {
      setRevealing(false);
    }
  }

  return (
    <div key={item.id} className="animate-fade-rise mx-auto max-w-2xl px-8 py-6">
      <div className="flex items-start gap-4">
        <Avatar name={item.title} size="lg" />
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight">{item.title}</h1>
            {item.favorite && (
              <Star size={16} className="fill-warning text-warning" />
            )}
          </div>
          <span className="text-sm text-muted">{item.category}</span>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-1">
        <Button variant="ghost" size="sm" icon={<Pencil size={14} />} onClick={onEdit}>
          Edit
        </Button>
        <Button variant="ghost" size="sm" icon={<CopyPlus size={14} />} disabled>
          Duplicate
        </Button>
        <Button
          variant="ghost"
          size="sm"
          icon={<Star size={14} />}
          onClick={onToggleFavorite}
        >
          {item.favorite ? "Unfavorite" : "Favorite"}
        </Button>
        <Button variant="ghost" size="sm" icon={<FolderInput size={14} />} disabled>
          Move
        </Button>
        <Button
          variant="danger"
          size="sm"
          icon={<Trash2 size={14} />}
          onClick={() => setConfirmingDelete(true)}
        >
          Delete
        </Button>
      </div>

      <div className="mt-5 space-y-2.5">
        {item.website && (
          <InformationCard
            icon={Globe}
            label="Website"
            actions={
              <>
                <CardAction icon={ExternalLink} label="Open website" disabled />
                <CardAction icon={Copy} label="Copy URL" onClick={copy} />
              </>
            }
          >
            {item.website}
          </InformationCard>
        )}

        {item.username && (
          <InformationCard
            icon={User}
            label="Username"
            actions={<CardAction icon={Copy} label="Copy username" onClick={copy} />}
          >
            {item.username}
          </InformationCard>
        )}

        {item.email && (
          <InformationCard
            icon={Mail}
            label="Email"
            actions={
              <>
                <CardAction icon={Send} label="Send email" disabled />
                <CardAction icon={Copy} label="Copy email" onClick={copy} />
              </>
            }
          >
            {item.email}
          </InformationCard>
        )}

        <InformationCard
          icon={KeyRound}
          label="Password"
          mono
          actions={
            <>
              <CardAction
                icon={revealedPassword !== null ? EyeOff : Eye}
                label={revealedPassword !== null ? "Hide password" : "Reveal password"}
                onClick={handleToggleReveal}
                disabled={revealing}
              />
              <CardAction icon={RefreshCw} label="Generate new password" disabled />
              <CardAction icon={History} label="Password history" disabled />
              <CardAction icon={Copy} label="Copy password" onClick={copy} />
            </>
          }
        >
          <span className="transition-all">
            {revealedPassword !== null ? revealedPassword : "•".repeat(16)}
          </span>
        </InformationCard>

        {item.notes && (
          <InformationCard
            icon={Tag}
            label="Notes"
            actions={<CardAction icon={Copy} label="Copy notes" onClick={copy} />}
          >
            {item.notes}
          </InformationCard>
        )}
      </div>

      <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
        <ReservedBlock
          icon={QrCode}
          title="One-time code (TOTP)"
          body="Add an authenticator secret to show rotating 2FA codes here."
        />
        <ReservedBlock
          icon={History}
          title="Password history"
          body="Previous passwords will be listed here once you change this one."
        />
        <ReservedBlock
          icon={Paperclip}
          title="Attachments"
          body="Encrypted files — recovery keys, licences — attach to this entry."
        />
        <ReservedBlock
          icon={Tag}
          title="Custom fields"
          body="Add typed fields: PIN, security question, API key, and more."
        />
      </div>

      {item.tags.length > 0 && (
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Tag size={14} className="text-muted" />
          {item.tags.map((t) => (
            <Badge key={t} tone="neutral">
              {t}
            </Badge>
          ))}
        </div>
      )}

      <div className="mt-6 flex items-center gap-2 border-t border-border pt-4 text-xs text-muted">
        <Clock size={13} />
        <span>Created {formatDate(item.createdAt)}</span>
        <span>·</span>
        <span>Modified {formatDate(item.modifiedAt)}</span>
      </div>

      {confirmingDelete && (
        <ConfirmDialog
          title="Delete this entry?"
          body={`"${item.title}" will be permanently deleted. This can't be undone.`}
          confirmLabel="Delete"
          danger
          onConfirm={() => {
            setConfirmingDelete(false);
            onDelete();
          }}
          onCancel={() => setConfirmingDelete(false)}
        />
      )}
    </div>
  );
}

function ReservedBlock({
  icon: Icon,
  title,
  body,
}: {
  icon: LucideIcon;
  title: string;
  body: string;
}) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-surface/40 p-3.5">
      <div className="flex items-center gap-2 text-sm font-medium text-muted">
        <Icon size={15} />
        {title}
      </div>
      <p className="mt-1 text-xs leading-relaxed text-muted">{body}</p>
    </div>
  );
}
```

- [ ] **Step 2: Rewrite `src/features/vault/VaultView.tsx`**

```typescript
import { useCallback, useEffect, useState } from "react";
import { KeyRound } from "lucide-react";
import { useAppStore } from "../../store/useAppStore";
import { vaultService } from "../../services/vault";
import type { ItemDetail, ItemSummary } from "../../types";
import { VaultToolbar } from "./VaultToolbar";
import { VaultList } from "./VaultList";
import { VaultDetail } from "./VaultDetail";
import { ItemForm } from "./ItemForm";

export function VaultView() {
  const selectedItemId = useAppStore((s) => s.selectedItemId);
  const selectItem = useAppStore((s) => s.selectItem);
  const pushToast = useAppStore((s) => s.pushToast);

  const [items, setItems] = useState<ItemSummary[]>([]);
  const [query, setQuery] = useState("");
  const [detail, setDetail] = useState<ItemDetail | null>(null);
  const [formOpen, setFormOpen] = useState<"create" | "edit" | null>(null);

  const refreshItems = useCallback(async () => {
    try {
      const result = await vaultService.listItems();
      setItems(result);
    } catch {
      pushToast("Couldn't load vault items.");
    }
  }, [pushToast]);

  useEffect(() => {
    refreshItems();
  }, [refreshItems]);

  useEffect(() => {
    if (!selectedItemId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    vaultService.getItem(selectedItemId).then(
      (d) => {
        if (!cancelled) setDetail(d);
      },
      () => {
        if (!cancelled) {
          setDetail(null);
          pushToast("Couldn't load that entry.");
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [selectedItemId, pushToast]);

  const filtered = items.filter((it) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return [it.title, it.website ?? "", ...it.tags].some((f) =>
      f.toLowerCase().includes(q),
    );
  });

  async function handleDelete(id: string) {
    try {
      await vaultService.deleteItem(id);
      selectItem(null);
      await refreshItems();
      pushToast("Entry deleted.");
    } catch {
      pushToast("Couldn't delete that entry.");
    }
  }

  async function handleToggleFavorite(id: string) {
    try {
      await vaultService.toggleFavorite(id);
      await refreshItems();
      if (selectedItemId === id) {
        const d = await vaultService.getItem(id);
        setDetail(d);
      }
    } catch {
      pushToast("Couldn't update favorite.");
    }
  }

  return (
    <div className="flex h-full flex-col">
      <VaultToolbar onNewEntry={() => setFormOpen("create")} />
      <div className="flex min-h-0 flex-1">
        <VaultList
          items={filtered}
          query={query}
          onQueryChange={setQuery}
          selectedId={selectedItemId}
          onSelect={selectItem}
        />
        <div className="min-w-0 flex-1 overflow-y-auto">
          {detail ? (
            <VaultDetail
              item={detail}
              onEdit={() => setFormOpen("edit")}
              onDelete={() => handleDelete(detail.id)}
              onToggleFavorite={() => handleToggleFavorite(detail.id)}
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-2 text-muted">
                <KeyRound size={24} />
              </div>
              <p className="text-sm font-medium">No entry selected</p>
              <p className="mt-1 text-sm text-muted">
                Choose an entry from the list to see its details.
              </p>
            </div>
          )}
        </div>
      </div>

      {formOpen && (
        <ItemForm
          mode={formOpen}
          initial={formOpen === "edit" ? detail : null}
          onClose={() => setFormOpen(null)}
          onSaved={async (summary) => {
            setFormOpen(null);
            await refreshItems();
            selectItem(summary.id);
          }}
        />
      )}
    </div>
  );
}
```

`AppShell.tsx` and `Sidebar.tsx` need no changes — `VaultView` still takes no props from `AppShell`, and `Sidebar`'s `lock` reference works unchanged whether `lock` is sync or async.

- [ ] **Step 3: Type-check**

```bash
pnpm exec tsc --noEmit
```

Expected: only remaining error is `src/data/mockVault.ts` (unused now, deleted in Task 21) — no other file should still reference `LoginItem`. If any other file still errors, find and fix it before moving to Task 21.

- [ ] **Step 4: Commit**

```bash
git add src/features/vault/VaultDetail.tsx src/features/vault/VaultView.tsx
git commit -m "feat(frontend): wire vault detail and view to real backend data"
```

---

### Task 21: Cleanup + manual verification

**Files:**

- Delete: `src/data/mockVault.ts`

**Interfaces:** none — this task removes dead code and verifies the whole slice end-to-end against the running app.

- [ ] **Step 1: Delete the mock data file**

```bash
git rm src/data/mockVault.ts
```

- [ ] **Step 2: Full type-check**

```bash
pnpm exec tsc --noEmit
```

Expected: zero errors. If anything still references `mockVault` or `LoginItem`, fix it now — every consumer should have been rewired in Tasks 15–20.

- [ ] **Step 3: Full Rust test suite**

```bash
cd src-tauri && cargo test
```

Expected: all tests from Tasks 1–10 pass (kdf: 4, aead: 4, error: 2, schema: 2, session: 1, model: 1, repository meta: 4, repository items: 14 = 32 tests total).

- [ ] **Step 4: Build check**

```bash
cd src-tauri && cargo build
```

Expected: clean build, no errors.

- [ ] **Step 5: Commit the cleanup**

```bash
git add -A
git commit -m "chore(frontend): remove mock vault data"
```

- [ ] **Step 6: Manual end-to-end verification — launch the app**

```bash
pnpm tauri dev
```

Wait for the native window to open (first launch after this many backend changes will recompile Rust — may take 1–2 minutes).

- [ ] **Step 7: Verify first-run vault creation**

In the running app: the `VaultSetup` screen should appear (no vault exists yet — this is a fresh `vault.db` in `app_data_dir()`, distinct from any old mock-data session). Enter a master password under 8 characters — confirm the inline length warning appears and submission is blocked. Enter a valid password, mismatch the confirmation field — confirm the "don't match" error. Enter matching valid passwords and submit — confirm the app transitions to the empty vault (Vault section, "No entries yet").

- [ ] **Step 8: Verify create/list/select**

Click **New Entry**. Fill in title "Test Entry", username "tester", password "hunter2", and a couple of tags. Save. Confirm: the entry appears in the list immediately, the list shows the website/category subtitle correctly, and clicking the entry shows its detail pane with username and notes visible but the password masked.

- [ ] **Step 9: Verify password reveal is real**

Click the reveal (eye) icon on the Password field. Confirm the actual password "hunter2" appears (not a mock string), and clicking again re-masks it. This is the one place proving `reveal_password` round-trips through real AEAD decryption.

- [ ] **Step 10: Verify edit preserves password when left blank**

Click **Edit** on the same entry. Change only the title to "Test Entry Updated", leave the password field blank, save. Confirm the title updates in the list and detail pane. Reveal the password again — confirm it's still "hunter2", not blanked or corrupted.

- [ ] **Step 11: Verify favorite toggle and delete**

Click **Favorite** in the quick-action bar — confirm the star appears next to the title in both the detail header and the list row. Click **Delete** — confirm the `ConfirmDialog` appears with the entry's name in the body text. Cancel it first (confirm nothing happens), then delete for real — confirm the entry disappears from the list and the detail pane returns to the empty "No entry selected" state.

- [ ] **Step 12: Verify lock/unlock round-trip with real data**

Create one more entry so the vault isn't empty. Click **Lock** in the sidebar. Confirm the `LockScreen` appears. Enter an incorrect password — confirm "Incorrect master password" displays and the app stays locked. Enter the correct master password — confirm the app unlocks and the previously-created entry is still present with correct data (title, tags, and revealed password all intact).

- [ ] **Step 13: Verify persistence across restart**

Close the app entirely (not just lock). Run `pnpm tauri dev` again. Confirm the app goes straight to `LockScreen` (not `VaultSetup` — `vault_exists()` correctly detects the existing `vault.db`), and unlocking with the master password restores the same items.

- [ ] **Step 14: Screenshot both themes**

Using the same approach as the UI skeleton slice (Playwright against the Vite dev server, or screenshots of the native window), capture the vault list+detail view and the create-entry form in both light and dark theme. Confirm no visual regressions from the skeleton polish pass — spacing, avatars, badges, and the reveal/copy icon buttons should look identical to before, just backed by real data now.

- [ ] **Step 15: Update `README.md`**

In the "What works today" section, replace:

```markdown
- Locked → unlocked flow (unlock is **stubbed** — any non-empty password).
```

with:

```markdown
- Locked → unlocked flow with real Argon2id + XChaCha20-Poly1305 encryption.
- Full Login item CRUD: create, edit, delete, favorite — all fields except
  title/website/category/tags/timestamps are encrypted at rest.
```

And update the "Roadmap" section to mark item 1 done:

```markdown
1. ~~Crypto + vault spine~~ — done: Argon2id, XChaCha20-Poly1305, SQLite, real unlock, Login CRUD.
2. Password generator + strength/entropy.
```

- [ ] **Step 16: Commit the README update**

```bash
git add README.md
git commit -m "docs: update README for crypto + vault spine completion"
```

---

## Post-plan notes

- The vault file lives at the OS app-data directory (e.g. `%APPDATA%\myPsswds\vault.db` on Windows) — deleting it resets the app to first-run `VaultSetup` state, useful for re-testing Step 7 without uninstalling.
- Nothing in this slice touches clipboard, auto-lock, or biometrics — those are separate future slices per the roadmap in `README.md` and the non-goals section of the design spec.
- If a dependency version pinned in this plan fails to resolve or compile (crate ecosystems move), bump the patch/minor version in `Cargo.toml` — the architecture doesn't depend on exact pins.
