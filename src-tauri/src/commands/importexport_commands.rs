use std::path::Path;

use tauri::State;

use crate::importexport::{self, ExportItem, ImportSummary};
use crate::vault::model::{NewItemInput, TotpInput};
use crate::vault::repository;
use crate::vault::session::SessionState;
use crate::vault::VaultError;

use super::vault_commands::with_session;

#[tauri::command]
pub fn export_csv(state: State<SessionState>, dest_path: String) -> Result<(), VaultError> {
    let csv_text = with_session(&state, |session| {
        let items = repository::list_export_items(&session.conn, &session.key)?;
        importexport::items_to_csv(&items)
    })?;
    std::fs::write(Path::new(&dest_path), csv_text)?;
    Ok(())
}

#[tauri::command]
pub fn export_encrypted(
    state: State<SessionState>,
    master_password: String,
    dest_path: String,
) -> Result<(), VaultError> {
    let sealed = with_session(&state, |session| {
        repository::verify_password_and_derive_key(&session.conn, &master_password)?;
        let items = repository::list_export_items(&session.conn, &session.key)?;
        importexport::seal_encrypted_export(&items, &master_password)
    })?;
    std::fs::write(Path::new(&dest_path), sealed)?;
    Ok(())
}

fn export_item_to_new_input(item: ExportItem) -> NewItemInput {
    let totp = item.totp_secret.map(|secret| TotpInput {
        secret,
        algorithm: item.totp_algorithm.unwrap_or_else(|| "SHA1".to_string()),
        digits: item.totp_digits.unwrap_or(6),
        period: item.totp_period.unwrap_or(30),
    });
    NewItemInput {
        title: item.title,
        website: item.website,
        category: item.category,
        tags: item.tags,
        username: item.username,
        email: item.email,
        password: item.password,
        notes: item.notes,
        totp,
    }
}

#[tauri::command]
pub fn import_file(
    state: State<SessionState>,
    src_path: String,
    password: Option<String>,
) -> Result<ImportSummary, VaultError> {
    let contents = std::fs::read_to_string(Path::new(&src_path))?;
    let is_csv = src_path.to_ascii_lowercase().ends_with(".csv");

    let (items, mut skipped) = if is_csv {
        importexport::items_from_csv(&contents)
    } else if importexport::is_encrypted_export(&contents) {
        let Some(password) = password else {
            return Err(VaultError::PasswordRequired);
        };
        (importexport::open_encrypted_export(&contents, &password)?, 0)
    } else {
        (importexport::items_from_json(&contents)?, 0)
    };

    let mut imported = 0u32;
    with_session(&state, |session| {
        for item in items {
            let input = export_item_to_new_input(item);
            if repository::insert_item(&session.conn, &session.key, &input).is_ok() {
                imported += 1;
            } else {
                skipped += 1;
            }
        }
        Ok(())
    })?;

    Ok(ImportSummary { imported, skipped })
}
