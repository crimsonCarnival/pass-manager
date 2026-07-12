use std::collections::HashMap;

use data_encoding::BASE64;
use serde::{Deserialize, Serialize};

use crate::crypto::{aead, kdf};
use crate::vault::VaultError;

/// Plaintext item shape shared by every export/import path. Distinct from
/// the DB-facing `NewItemInput`/`ItemDetail` — this is the "flat, portable"
/// representation, TOTP secret already re-encoded to base32 rather than raw
/// ciphertext columns.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportItem {
    pub title: String,
    pub website: Option<String>,
    pub category: String,
    pub tags: Vec<String>,
    pub username: Option<String>,
    pub email: Option<String>,
    pub password: String,
    pub notes: Option<String>,
    pub totp_secret: Option<String>,
    pub totp_algorithm: Option<String>,
    pub totp_digits: Option<u32>,
    pub totp_period: Option<u32>,
}

#[derive(Debug, Serialize)]
pub struct ImportSummary {
    pub imported: u32,
    pub skipped: u32,
}

// ---------------------------------------------------------------------
// Encrypted export format
// ---------------------------------------------------------------------

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EncryptedExportFile {
    version: u8,
    kdf_salt: String,
    argon2_mem_kib: u32,
    argon2_iterations: u32,
    argon2_parallelism: u32,
    nonce: String,
    ciphertext: String,
}

/// Encrypts `items` with a key freshly derived from `password` — a new salt
/// every time, independent of the live vault's own KDF salt, so the export
/// is cryptographically isolated from the vault file itself.
pub fn seal_encrypted_export(items: &[ExportItem], password: &str) -> Result<String, VaultError> {
    let plaintext = serde_json::to_vec(items).map_err(|e| VaultError::Crypto(e.to_string()))?;
    let salt = kdf::generate_salt();
    let key = kdf::derive_key(password, &salt).map_err(|e| VaultError::Crypto(e.to_string()))?;
    let (nonce, ciphertext) =
        aead::encrypt(&key, &plaintext).map_err(|e| VaultError::Crypto(e.to_string()))?;

    let file = EncryptedExportFile {
        version: 1,
        kdf_salt: BASE64.encode(&salt),
        argon2_mem_kib: kdf::ARGON2_MEM_KIB,
        argon2_iterations: kdf::ARGON2_ITERATIONS,
        argon2_parallelism: kdf::ARGON2_PARALLELISM,
        nonce: BASE64.encode(&nonce),
        ciphertext: BASE64.encode(&ciphertext),
    };
    serde_json::to_string_pretty(&file).map_err(|e| VaultError::Crypto(e.to_string()))
}

/// `true` if `contents` looks like our encrypted export shape (has a
/// top-level `ciphertext` field) rather than a plain JSON item array.
pub fn is_encrypted_export(contents: &str) -> bool {
    serde_json::from_str::<serde_json::Value>(contents)
        .ok()
        .and_then(|v| v.get("ciphertext").map(|_| ()))
        .is_some()
}

pub fn open_encrypted_export(contents: &str, password: &str) -> Result<Vec<ExportItem>, VaultError> {
    let file: EncryptedExportFile =
        serde_json::from_str(contents).map_err(|e| VaultError::Crypto(e.to_string()))?;
    let salt = BASE64.decode(file.kdf_salt.as_bytes()).map_err(|e| VaultError::Crypto(e.to_string()))?;
    let nonce = BASE64.decode(file.nonce.as_bytes()).map_err(|e| VaultError::Crypto(e.to_string()))?;
    let ciphertext =
        BASE64.decode(file.ciphertext.as_bytes()).map_err(|e| VaultError::Crypto(e.to_string()))?;

    let key = kdf::derive_key_with_params(
        password,
        &salt,
        file.argon2_mem_kib,
        file.argon2_iterations,
        file.argon2_parallelism,
    )
    .map_err(|e| VaultError::Crypto(e.to_string()))?;

    let plaintext = aead::decrypt(&key, &nonce, &ciphertext).map_err(|_| VaultError::WrongPassword)?;
    serde_json::from_slice(&plaintext).map_err(|e| VaultError::Crypto(e.to_string()))
}

// ---------------------------------------------------------------------
// Plain JSON
// ---------------------------------------------------------------------

pub fn items_from_json(contents: &str) -> Result<Vec<ExportItem>, VaultError> {
    serde_json::from_str(contents).map_err(|e| VaultError::Crypto(e.to_string()))
}

// ---------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------

const CSV_HEADERS: &[&str] = &[
    "title", "website", "category", "tags", "username", "email", "password", "notes",
    "totpSecret", "totpAlgorithm", "totpDigits", "totpPeriod",
];

pub fn items_to_csv(items: &[ExportItem]) -> Result<String, VaultError> {
    let mut writer = csv::WriterBuilder::new().from_writer(vec![]);
    writer.write_record(CSV_HEADERS).map_err(|e| VaultError::Io(e.to_string()))?;
    for item in items {
        writer
            .write_record([
                item.title.as_str(),
                item.website.as_deref().unwrap_or(""),
                item.category.as_str(),
                &item.tags.join(","),
                item.username.as_deref().unwrap_or(""),
                item.email.as_deref().unwrap_or(""),
                item.password.as_str(),
                item.notes.as_deref().unwrap_or(""),
                item.totp_secret.as_deref().unwrap_or(""),
                item.totp_algorithm.as_deref().unwrap_or(""),
                &item.totp_digits.map(|d| d.to_string()).unwrap_or_default(),
                &item.totp_period.map(|p| p.to_string()).unwrap_or_default(),
            ])
            .map_err(|e| VaultError::Io(e.to_string()))?;
    }
    let bytes = writer.into_inner().map_err(|e| VaultError::Io(e.to_string()))?;
    String::from_utf8(bytes).map_err(|e| VaultError::Io(e.to_string()))
}

/// Maps a source CSV header (case-insensitive) to this app's canonical field
/// name. Recognizes this app's own export headers plus Bitwarden's actual
/// CSV export headers, so that file works without a bespoke parser.
fn canonical_field(header: &str) -> Option<&'static str> {
    match header.trim().to_lowercase().as_str() {
        "title" | "name" => Some("title"),
        "website" | "login_uri" | "url" | "uri" => Some("website"),
        "category" | "folder" => Some("category"),
        "tags" => Some("tags"),
        "username" | "login_username" => Some("username"),
        "email" => Some("email"),
        "password" | "login_password" => Some("password"),
        "notes" | "note" => Some("notes"),
        "totpsecret" | "login_totp" => Some("totpSecret"),
        "totpalgorithm" => Some("totpAlgorithm"),
        "totpdigits" => Some("totpDigits"),
        "totpperiod" => Some("totpPeriod"),
        _ => None,
    }
}

/// Rows missing a password are dropped and counted as skipped rather than
/// erroring the whole import — one bad row shouldn't block the rest.
pub fn items_from_csv(contents: &str) -> (Vec<ExportItem>, u32) {
    let mut reader = csv::ReaderBuilder::new().has_headers(true).from_reader(contents.as_bytes());

    let field_index: HashMap<&'static str, usize> = match reader.headers() {
        Ok(headers) => headers
            .iter()
            .enumerate()
            .filter_map(|(i, h)| canonical_field(h).map(|f| (f, i)))
            .collect(),
        Err(_) => return (Vec::new(), 0),
    };

    let get = |record: &csv::StringRecord, field: &str| -> Option<String> {
        field_index.get(field).and_then(|&i| record.get(i)).map(str::trim).filter(|s| !s.is_empty()).map(String::from)
    };

    let mut items = Vec::new();
    let mut skipped = 0u32;

    for result in reader.records() {
        let Ok(record) = result else {
            skipped += 1;
            continue;
        };
        let Some(password) = get(&record, "password") else {
            skipped += 1;
            continue;
        };
        items.push(ExportItem {
            title: get(&record, "title").unwrap_or_else(|| "Untitled".to_string()),
            website: get(&record, "website"),
            category: get(&record, "category").unwrap_or_else(|| "Personal".to_string()),
            tags: get(&record, "tags").map(|t| t.split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect()).unwrap_or_default(),
            username: get(&record, "username"),
            email: get(&record, "email"),
            password,
            notes: get(&record, "notes"),
            totp_secret: get(&record, "totpSecret"),
            totp_algorithm: get(&record, "totpAlgorithm"),
            totp_digits: get(&record, "totpDigits").and_then(|s| s.parse().ok()),
            totp_period: get(&record, "totpPeriod").and_then(|s| s.parse().ok()),
        });
    }

    (items, skipped)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_item() -> ExportItem {
        ExportItem {
            title: "GitHub".into(),
            website: Some("github.com".into()),
            category: "Work".into(),
            tags: vec!["dev".into(), "2fa".into()],
            username: Some("gburpy".into()),
            email: None,
            password: "correct-horse-battery-staple".into(),
            notes: None,
            totp_secret: Some("JBSWY3DPEHPK3PXP".into()),
            totp_algorithm: Some("SHA1".into()),
            totp_digits: Some(6),
            totp_period: Some(30),
        }
    }

    #[test]
    fn encrypted_export_round_trips_with_correct_password() {
        let items = vec![sample_item()];
        let sealed = seal_encrypted_export(&items, "master-pw").unwrap();
        assert!(is_encrypted_export(&sealed));

        let opened = open_encrypted_export(&sealed, "master-pw").unwrap();
        assert_eq!(opened.len(), 1);
        assert_eq!(opened[0].title, "GitHub");
        assert_eq!(opened[0].password, "correct-horse-battery-staple");
    }

    #[test]
    fn encrypted_export_rejects_wrong_password() {
        let sealed = seal_encrypted_export(&[sample_item()], "master-pw").unwrap();
        let result = open_encrypted_export(&sealed, "wrong-pw");
        assert!(matches!(result, Err(VaultError::WrongPassword)));
    }

    #[test]
    fn plain_json_is_not_detected_as_encrypted() {
        let json = serde_json::to_string(&[sample_item()]).unwrap();
        assert!(!is_encrypted_export(&json));
        let parsed = items_from_json(&json).unwrap();
        assert_eq!(parsed[0].title, "GitHub");
    }

    #[test]
    fn csv_round_trips_including_tags_and_totp() {
        let items = vec![sample_item()];
        let csv_text = items_to_csv(&items).unwrap();
        let (parsed, skipped) = items_from_csv(&csv_text);

        assert_eq!(skipped, 0);
        assert_eq!(parsed.len(), 1);
        assert_eq!(parsed[0].title, "GitHub");
        assert_eq!(parsed[0].tags, vec!["dev".to_string(), "2fa".to_string()]);
        assert_eq!(parsed[0].totp_secret.as_deref(), Some("JBSWY3DPEHPK3PXP"));
        assert_eq!(parsed[0].totp_digits, Some(6));
    }

    #[test]
    fn csv_import_recognizes_bitwarden_style_headers() {
        let csv_text = "name,login_username,login_password,login_uri\nGitHub,gburpy,hunter2,github.com\n";
        let (parsed, skipped) = items_from_csv(csv_text);

        assert_eq!(skipped, 0);
        assert_eq!(parsed.len(), 1);
        assert_eq!(parsed[0].title, "GitHub");
        assert_eq!(parsed[0].username.as_deref(), Some("gburpy"));
        assert_eq!(parsed[0].password, "hunter2");
        assert_eq!(parsed[0].website.as_deref(), Some("github.com"));
    }

    #[test]
    fn csv_rows_without_a_password_are_skipped_not_erroring() {
        let csv_text = "title,password\nHas password,hunter2\nNo password,\n";
        let (parsed, skipped) = items_from_csv(csv_text);

        assert_eq!(parsed.len(), 1);
        assert_eq!(skipped, 1);
    }

    #[test]
    fn csv_missing_category_defaults_to_personal() {
        let csv_text = "title,password\nEntry,hunter2\n";
        let (parsed, _) = items_from_csv(csv_text);
        assert_eq!(parsed[0].category, "Personal");
    }
}
