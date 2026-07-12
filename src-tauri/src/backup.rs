use std::fs;
use std::path::Path;

use chrono::{DateTime, NaiveDateTime, Utc};
use serde::Serialize;

use crate::vault::VaultError;

const BACKUPS_DIRNAME: &str = "backups";
const PREFIX: &str = "vault-";
const EXT: &str = ".db";
const TIMESTAMP_FMT: &str = "%Y-%m-%dT%H-%M-%S%.3f";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupEntry {
    pub filename: String,
    pub created_at: String,
}

pub fn backups_dir(vault_dir: &Path) -> std::path::PathBuf {
    vault_dir.join(BACKUPS_DIRNAME)
}

fn parse_created_at(filename: &str) -> Option<String> {
    let stamp = filename.strip_prefix(PREFIX)?.strip_suffix(EXT)?;
    let naive = NaiveDateTime::parse_from_str(stamp, TIMESTAMP_FMT).ok()?;
    Some(DateTime::<Utc>::from_naive_utc_and_offset(naive, Utc).to_rfc3339())
}

/// Newest first. Only ever considers files matching this module's own
/// naming scheme — a defensive filter against stray files in the folder.
pub fn list_backups_in(dir: &Path) -> Result<Vec<BackupEntry>, VaultError> {
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut entries: Vec<BackupEntry> = fs::read_dir(dir)?
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let filename = e.file_name().to_string_lossy().into_owned();
            let created_at = parse_created_at(&filename)?;
            Some(BackupEntry { filename, created_at })
        })
        .collect();
    entries.sort_by(|a, b| b.filename.cmp(&a.filename));
    Ok(entries)
}

fn prune(dir: &Path, keep: u32) -> Result<(), VaultError> {
    let entries = list_backups_in(dir)?; // newest first
    for stale in entries.into_iter().skip(keep as usize) {
        fs::remove_file(dir.join(&stale.filename)).ok();
    }
    Ok(())
}

/// Copies `vault_path` into `dir` with a timestamped name, then prunes
/// anything beyond `keep_versions` (`None` = unlimited).
pub fn create_backup_in(
    vault_path: &Path,
    dir: &Path,
    keep_versions: Option<u32>,
) -> Result<BackupEntry, VaultError> {
    fs::create_dir_all(dir)?;
    let now = Utc::now();
    let filename = format!("{PREFIX}{}{EXT}", now.format(TIMESTAMP_FMT));
    fs::copy(vault_path, dir.join(&filename))?;

    if let Some(keep) = keep_versions {
        prune(dir, keep)?;
    }

    Ok(BackupEntry { filename, created_at: now.to_rfc3339() })
}

/// `filename` arrives as a plain Tauri command argument — frontend-
/// controlled, not just a value we handed back from `list_backups_in`. It
/// must match this module's own naming scheme exactly (single path
/// component, `vault-<timestamp>.db`) before it's ever joined onto `dir`,
/// otherwise a crafted `../../` value could read an arbitrary local file
/// into the vault slot.
fn is_safe_backup_filename(filename: &str) -> bool {
    use std::path::Component;
    let path = Path::new(filename);
    matches!(path.components().collect::<Vec<_>>().as_slice(), [Component::Normal(_)])
        && parse_created_at(filename).is_some()
}

/// Copies `dir/filename` over `vault_path`. Caller is responsible for
/// taking a safety-net backup of the pre-restore state first.
pub fn restore_backup_in(vault_path: &Path, dir: &Path, filename: &str) -> Result<(), VaultError> {
    if !is_safe_backup_filename(filename) {
        return Err(VaultError::NotFound);
    }
    let src = dir.join(filename);
    if !src.exists() {
        return Err(VaultError::NotFound);
    }
    fs::copy(&src, vault_path)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    struct TempDir(PathBuf);

    impl TempDir {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!("myp-backup-test-{}", uuid::Uuid::new_v4()));
            fs::create_dir_all(&path).unwrap();
            TempDir(path)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            fs::remove_dir_all(&self.0).ok();
        }
    }

    fn touch_vault(dir: &Path, contents: &[u8]) -> PathBuf {
        let path = dir.join("vault.db");
        fs::write(&path, contents).unwrap();
        path
    }

    #[test]
    fn create_backup_copies_content_and_lists_it() {
        let dir = TempDir::new();
        let vault_path = touch_vault(&dir.0, b"vault-bytes");
        let backups = backups_dir(&dir.0);

        let entry = create_backup_in(&vault_path, &backups, None).unwrap();
        let listed = list_backups_in(&backups).unwrap();

        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].filename, entry.filename);
        assert_eq!(fs::read(backups.join(&entry.filename)).unwrap(), b"vault-bytes");
    }

    #[test]
    fn list_backups_on_missing_dir_is_empty_not_an_error() {
        let dir = TempDir::new();
        let backups = backups_dir(&dir.0); // never created
        assert!(list_backups_in(&backups).unwrap().is_empty());
    }

    #[test]
    fn list_backups_ignores_unrelated_files() {
        let dir = TempDir::new();
        let backups = backups_dir(&dir.0);
        fs::create_dir_all(&backups).unwrap();
        fs::write(backups.join("not-a-backup.txt"), b"x").unwrap();
        assert!(list_backups_in(&backups).unwrap().is_empty());
    }

    #[test]
    fn rotation_keeps_only_the_newest_n() {
        let dir = TempDir::new();
        let vault_path = touch_vault(&dir.0, b"x");
        let backups = backups_dir(&dir.0);

        for _ in 0..5 {
            create_backup_in(&vault_path, &backups, Some(3)).unwrap();
            std::thread::sleep(std::time::Duration::from_millis(5));
        }

        assert_eq!(list_backups_in(&backups).unwrap().len(), 3);
    }

    #[test]
    fn no_keep_versions_means_unlimited() {
        let dir = TempDir::new();
        let vault_path = touch_vault(&dir.0, b"x");
        let backups = backups_dir(&dir.0);

        for _ in 0..3 {
            create_backup_in(&vault_path, &backups, None).unwrap();
            std::thread::sleep(std::time::Duration::from_millis(5));
        }

        assert_eq!(list_backups_in(&backups).unwrap().len(), 3);
    }

    #[test]
    fn restore_overwrites_vault_with_backup_content() {
        let dir = TempDir::new();
        let vault_path = touch_vault(&dir.0, b"original");
        let backups = backups_dir(&dir.0);
        let entry = create_backup_in(&vault_path, &backups, None).unwrap();

        fs::write(&vault_path, b"changed-after-backup").unwrap();
        restore_backup_in(&vault_path, &backups, &entry.filename).unwrap();

        assert_eq!(fs::read(&vault_path).unwrap(), b"original");
    }

    #[test]
    fn restoring_missing_backup_returns_not_found() {
        let dir = TempDir::new();
        let vault_path = touch_vault(&dir.0, b"x");
        let backups = backups_dir(&dir.0);

        let result = restore_backup_in(&vault_path, &backups, "vault-does-not-exist.db");
        assert!(matches!(result, Err(VaultError::NotFound)));
    }

    #[test]
    fn restore_rejects_path_traversal_filenames() {
        let dir = TempDir::new();
        let vault_path = touch_vault(&dir.0, b"original");
        let backups = backups_dir(&dir.0);
        fs::create_dir_all(&backups).unwrap();

        // A file that exists outside the backups dir — must never be reachable.
        let secret = dir.0.join("secret.txt");
        fs::write(&secret, b"not-a-backup").unwrap();

        for traversal in [
            "../secret.txt",
            "..\\secret.txt",
            "../../secret.txt",
            "subdir/vault-2026-01-01T00-00-00.000.db",
        ] {
            let result = restore_backup_in(&vault_path, &backups, traversal);
            assert!(matches!(result, Err(VaultError::NotFound)), "expected rejection for {traversal}");
        }
        assert_eq!(fs::read(&vault_path).unwrap(), b"original");
    }

    #[test]
    fn restore_rejects_filenames_that_dont_match_the_naming_scheme() {
        let dir = TempDir::new();
        let vault_path = touch_vault(&dir.0, b"original");
        let backups = backups_dir(&dir.0);
        fs::create_dir_all(&backups).unwrap();
        fs::write(backups.join("not-a-backup.db"), b"forged").unwrap();

        let result = restore_backup_in(&vault_path, &backups, "not-a-backup.db");
        assert!(matches!(result, Err(VaultError::NotFound)));
        assert_eq!(fs::read(&vault_path).unwrap(), b"original");
    }
}
