use std::path::PathBuf;

use rusqlite::Connection;
use tauri::{Manager, State};
use zeroize::Zeroize;

use crate::vault::model::{ItemDetail, ItemInput, ItemSummary, NewItemInput};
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
