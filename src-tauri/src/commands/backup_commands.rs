use tauri::State;
use zeroize::Zeroize;

use crate::backup::{self, BackupEntry};
use crate::portable::{self, VaultProbe};
use crate::vault::session::SessionState;
use crate::vault::VaultError;

#[tauri::command]
pub fn list_backups(app: tauri::AppHandle) -> Result<Vec<BackupEntry>, VaultError> {
    let resolved = portable::resolve_existing_vault_dir(&app)?;
    backup::list_backups_in(&backup::backups_dir(resolved.dir()))
}

#[tauri::command]
pub fn create_backup(
    app: tauri::AppHandle,
    keep_versions: Option<u32>,
) -> Result<BackupEntry, VaultError> {
    let resolved = portable::resolve_existing_vault_dir(&app)?;
    let vault_path = portable::vault_path(resolved.dir());
    backup::create_backup_in(&vault_path, &backup::backups_dir(resolved.dir()), keep_versions)
}

/// Locks the session, takes a safety-net backup of the current (pre-restore)
/// state, then overwrites the live vault with the chosen backup.
#[tauri::command]
pub fn restore_backup(
    app: tauri::AppHandle,
    state: State<SessionState>,
    filename: String,
) -> Result<VaultProbe, VaultError> {
    {
        let mut guard = state.lock().unwrap();
        if let Some(mut session) = guard.take() {
            session.key.zeroize();
        }
    }

    let resolved = portable::resolve_existing_vault_dir(&app)?;
    let vault_path = portable::vault_path(resolved.dir());
    let dir = backup::backups_dir(resolved.dir());

    backup::create_backup_in(&vault_path, &dir, None)?;
    backup::restore_backup_in(&vault_path, &dir, &filename)?;

    portable::current_probe(&app)
}
