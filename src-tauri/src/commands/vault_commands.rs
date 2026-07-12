use std::path::PathBuf;

use rusqlite::Connection;
use tauri::State;
use zeroize::Zeroize;

use crate::portable::{self, VaultProbe};
use crate::totp::TotpCode;
use crate::vault::model::{
    CreditCardSecrets, ItemDetail, ItemInput, ItemSummary, NewItemInput, PasswordHistoryEntry,
};
use crate::vault::repository;
use crate::vault::schema;
use crate::vault::session::{SessionState, VaultSession};
use crate::vault::VaultError;

/// Opens the DB with foreign keys enabled — SQLite has them off by default per
/// connection, and password_history's ON DELETE CASCADE relies on this.
fn open_connection(path: &PathBuf) -> Result<Connection, VaultError> {
    let conn = Connection::open(path)?;
    conn.execute_batch("PRAGMA foreign_keys = ON;")?;
    Ok(conn)
}

#[tauri::command]
pub fn vault_exists(app: tauri::AppHandle) -> Result<VaultProbe, VaultError> {
    let resolved = portable::resolve_existing_vault_dir(&app)?;
    let exists = portable::vault_path(resolved.dir()).exists();
    Ok(VaultProbe {
        exists,
        using_fallback: exists && resolved.used_fallback(),
    })
}

#[tauri::command]
pub fn create_vault(
    app: tauri::AppHandle,
    state: State<SessionState>,
    master_password: String,
) -> Result<(), VaultError> {
    let dir = portable::target_vault_dir(&app)?;
    std::fs::create_dir_all(&dir)?;
    let path = portable::vault_path(&dir);
    let conn = open_connection(&path)?;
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
    let resolved = portable::resolve_existing_vault_dir(&app)?;
    let path = portable::vault_path(resolved.dir());
    let conn = open_connection(&path)?;
    schema::initialize_schema(&conn)?;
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

pub(super) fn with_session<T>(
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
pub fn search_items(state: State<SessionState>, query: String) -> Result<Vec<ItemSummary>, VaultError> {
    with_session(&state, |session| {
        repository::search_items(&session.conn, &session.key, &query)
    })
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

#[tauri::command]
pub fn list_password_history(
    state: State<SessionState>,
    item_id: String,
) -> Result<Vec<PasswordHistoryEntry>, VaultError> {
    with_session(&state, |session| {
        repository::list_password_history(&session.conn, &item_id)
    })
}

#[tauri::command]
pub fn reveal_history_password(
    state: State<SessionState>,
    history_id: String,
) -> Result<String, VaultError> {
    with_session(&state, |session| {
        repository::reveal_history_password(&session.conn, &session.key, &history_id)
    })
}

#[tauri::command]
pub fn get_totp_code(state: State<SessionState>, id: String) -> Result<TotpCode, VaultError> {
    with_session(&state, |session| {
        repository::get_totp_code(&session.conn, &session.key, &id)
    })
}

#[tauri::command]
pub fn reveal_totp_secret(state: State<SessionState>, id: String) -> Result<String, VaultError> {
    with_session(&state, |session| {
        repository::reveal_totp_secret(&session.conn, &session.key, &id)
    })
}

#[tauri::command]
pub fn reveal_credit_card(state: State<SessionState>, id: String) -> Result<CreditCardSecrets, VaultError> {
    with_session(&state, |session| {
        repository::reveal_credit_card(&session.conn, &session.key, &id)
    })
}
