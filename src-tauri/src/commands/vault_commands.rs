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
