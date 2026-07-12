use std::path::PathBuf;

use tauri::State;
use zeroize::Zeroize;

use crate::portable::{self, VaultLocationInfo, VaultProbe};
use crate::vault::session::SessionState;
use crate::vault::VaultError;

#[tauri::command]
pub fn get_vault_location(app: tauri::AppHandle) -> Result<VaultLocationInfo, VaultError> {
    portable::location_info(&app)
}

/// Locks the session (required to close the file handle before moving
/// vault.db on Windows), moves the vault file into `new_dir`, and updates
/// the location pointer.
#[tauri::command]
pub fn relocate_vault(
    app: tauri::AppHandle,
    state: State<SessionState>,
    new_dir: String,
) -> Result<VaultProbe, VaultError> {
    {
        let mut guard = state.lock().unwrap();
        if let Some(mut session) = guard.take() {
            session.key.zeroize();
        }
    }

    let new_dir = PathBuf::from(new_dir);
    let current = portable::resolve_existing_vault_dir(&app)?;
    let from = portable::vault_path(current.dir());
    std::fs::create_dir_all(&new_dir)?;
    let to = portable::vault_path(&new_dir);
    if from != to {
        std::fs::rename(&from, &to)?;
    }
    portable::set_location(&app, &new_dir)?;
    portable::current_probe(&app)
}

/// Repoints at `new_dir` without moving any file — for reconnecting to a
/// vault that already exists elsewhere (e.g. drive remounted at a different
/// path), or for starting fresh at a new location.
#[tauri::command]
pub fn point_vault_location(app: tauri::AppHandle, new_dir: String) -> Result<VaultProbe, VaultError> {
    portable::set_location(&app, &PathBuf::from(new_dir))?;
    portable::current_probe(&app)
}
