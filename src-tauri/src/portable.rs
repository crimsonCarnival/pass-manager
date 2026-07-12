use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::Manager;

use crate::vault::VaultError;

const VAULT_FILENAME: &str = "vault.db";
const POINTER_FILENAME: &str = "location.json";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultProbe {
    pub exists: bool,
    pub using_fallback: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultLocationInfo {
    pub dir: String,
    pub is_default: bool,
}

#[derive(Serialize, Deserialize)]
struct PointerFile {
    vault_dir: String,
}

pub enum ResolvedVault {
    /// No location override configured — this is just the ordinary default.
    AtDefault(PathBuf),
    /// Override configured and reachable.
    AtPointer(PathBuf),
    /// Override configured but unreachable; using the default vault instead.
    /// The only variant that should surface as a "using fallback" banner.
    FallenBackToDefault(PathBuf),
}

impl ResolvedVault {
    pub fn dir(&self) -> &Path {
        match self {
            ResolvedVault::AtDefault(p)
            | ResolvedVault::AtPointer(p)
            | ResolvedVault::FallenBackToDefault(p) => p,
        }
    }

    pub fn used_fallback(&self) -> bool {
        matches!(self, ResolvedVault::FallenBackToDefault(_))
    }
}

fn default_vault_dir(app: &tauri::AppHandle) -> Result<PathBuf, VaultError> {
    app.path().app_data_dir().map_err(|e| VaultError::Io(e.to_string()))
}

fn pointer_file_path(app: &tauri::AppHandle) -> Result<PathBuf, VaultError> {
    Ok(default_vault_dir(app)?.join(POINTER_FILENAME))
}

fn read_pointer_dir(app: &tauri::AppHandle) -> Result<Option<PathBuf>, VaultError> {
    let path = pointer_file_path(app)?;
    if !path.exists() {
        return Ok(None);
    }
    let contents = std::fs::read_to_string(&path)?;
    let pointer: PointerFile = serde_json::from_str(&contents).map_err(|e| VaultError::Io(e.to_string()))?;
    Ok(Some(PathBuf::from(pointer.vault_dir)))
}

/// Writes the pointer, or clears it if `dir` is the default location —
/// "reset to default" is expressed as "no override" rather than a pointer
/// that happens to match.
fn write_pointer_dir(app: &tauri::AppHandle, dir: &Path) -> Result<(), VaultError> {
    let default_dir = default_vault_dir(app)?;
    let pointer_path = pointer_file_path(app)?;

    if dir == default_dir {
        if pointer_path.exists() {
            std::fs::remove_file(&pointer_path)?;
        }
        return Ok(());
    }

    let contents = serde_json::to_string(&PointerFile {
        vault_dir: dir.to_string_lossy().into_owned(),
    })
    .map_err(|e| VaultError::Io(e.to_string()))?;
    std::fs::write(&pointer_path, contents)?;
    Ok(())
}

/// Where to write a *new* vault — no existence check, since creating is the point.
pub fn target_vault_dir(app: &tauri::AppHandle) -> Result<PathBuf, VaultError> {
    match read_pointer_dir(app)? {
        Some(dir) => Ok(dir),
        None => default_vault_dir(app),
    }
}

fn has_vault(dir: &Path) -> bool {
    dir.join(VAULT_FILENAME).exists()
}

/// Where to find an *existing* vault. Fallback only ever targets a dir that
/// already has a vault.db — never creates one at the fallback location.
/// Pure over its inputs so the branching can be unit tested against real
/// temp directories without a Tauri `AppHandle`.
fn resolve(pointer_dir: Option<&Path>, default_dir: &Path) -> Result<ResolvedVault, VaultError> {
    match pointer_dir {
        None => Ok(ResolvedVault::AtDefault(default_dir.to_path_buf())),
        Some(pointer_dir) => {
            if has_vault(pointer_dir) {
                Ok(ResolvedVault::AtPointer(pointer_dir.to_path_buf()))
            } else if has_vault(default_dir) {
                Ok(ResolvedVault::FallenBackToDefault(default_dir.to_path_buf()))
            } else {
                Err(VaultError::LocationUnavailable(
                    pointer_dir.to_string_lossy().into_owned(),
                ))
            }
        }
    }
}

pub fn resolve_existing_vault_dir(app: &tauri::AppHandle) -> Result<ResolvedVault, VaultError> {
    let default_dir = default_vault_dir(app)?;
    let pointer_dir = read_pointer_dir(app)?;
    resolve(pointer_dir.as_deref(), &default_dir)
}

pub fn vault_path(dir: &Path) -> PathBuf {
    dir.join(VAULT_FILENAME)
}

pub fn location_info(app: &tauri::AppHandle) -> Result<VaultLocationInfo, VaultError> {
    let default_dir = default_vault_dir(app)?;
    let dir = target_vault_dir(app)?;
    Ok(VaultLocationInfo {
        is_default: dir == default_dir,
        dir: dir.to_string_lossy().into_owned(),
    })
}

pub fn set_location(app: &tauri::AppHandle, new_dir: &Path) -> Result<(), VaultError> {
    std::fs::create_dir_all(new_dir)?;
    write_pointer_dir(app, new_dir)
}

/// Re-resolves the vault after a relocation/restore. `LocationUnavailable`
/// (nothing reachable) collapses to "doesn't exist" here rather than an
/// error — the caller already knows a location change just happened, so a
/// missing vault is reported the same way it would be on a normal first run.
pub fn current_probe(app: &tauri::AppHandle) -> Result<VaultProbe, VaultError> {
    match resolve_existing_vault_dir(app) {
        Ok(resolved) => {
            let exists = vault_path(resolved.dir()).exists();
            Ok(VaultProbe { exists, using_fallback: exists && resolved.used_fallback() })
        }
        Err(VaultError::LocationUnavailable(_)) => Ok(VaultProbe { exists: false, using_fallback: false }),
        Err(e) => Err(e),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    struct TempDir(PathBuf);

    impl TempDir {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!("myp-test-{}", uuid::Uuid::new_v4()));
            fs::create_dir_all(&path).unwrap();
            TempDir(path)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            fs::remove_dir_all(&self.0).ok();
        }
    }

    fn touch_vault(dir: &Path) {
        fs::create_dir_all(dir).unwrap();
        fs::write(dir.join(VAULT_FILENAME), b"x").unwrap();
    }

    #[test]
    fn no_pointer_uses_default_without_being_a_fallback() {
        let default_dir = TempDir::new();
        touch_vault(&default_dir.0);

        let resolved = resolve(None, &default_dir.0).unwrap();
        assert!(!resolved.used_fallback());
        assert_eq!(resolved.dir(), default_dir.0.as_path());
    }

    #[test]
    fn pointer_with_vault_is_used_directly_no_fallback() {
        let default_dir = TempDir::new();
        let pointer_dir = TempDir::new();
        touch_vault(&pointer_dir.0);

        let resolved = resolve(Some(&pointer_dir.0), &default_dir.0).unwrap();
        assert!(!resolved.used_fallback());
        assert_eq!(resolved.dir(), pointer_dir.0.as_path());
    }

    #[test]
    fn pointer_missing_vault_falls_back_to_existing_default() {
        let default_dir = TempDir::new();
        touch_vault(&default_dir.0);
        let pointer_dir = TempDir::new(); // no vault.db here

        let resolved = resolve(Some(&pointer_dir.0), &default_dir.0).unwrap();
        assert!(resolved.used_fallback());
        assert_eq!(resolved.dir(), default_dir.0.as_path());
    }

    #[test]
    fn pointer_missing_and_no_default_vault_is_location_unavailable() {
        let default_dir = TempDir::new(); // no vault.db
        let pointer_dir = TempDir::new(); // no vault.db

        let result = resolve(Some(&pointer_dir.0), &default_dir.0);
        assert!(matches!(result, Err(VaultError::LocationUnavailable(_))));
    }

    #[test]
    fn has_vault_reflects_file_presence() {
        let tmp = TempDir::new();
        assert!(!has_vault(&tmp.0));
        touch_vault(&tmp.0);
        assert!(has_vault(&tmp.0));
    }
}
