use tauri::AppHandle;
use tauri_plugin_clipboard_manager::ClipboardExt;

use crate::generator::{self, GeneratedPassword, GeneratorOptions};
use crate::vault::VaultError;

#[tauri::command]
pub fn generate_password(options: GeneratorOptions) -> Result<GeneratedPassword, VaultError> {
    generator::generate(&options)
}

#[tauri::command]
pub fn copy_secret(app: AppHandle, text: String) -> Result<(), VaultError> {
    app.clipboard()
        .write_text(text)
        .map_err(|e| VaultError::Clipboard(e.to_string()))
}

/// Clears the clipboard only if it still holds what we put there — avoids
/// stomping on something the user copied after us.
#[tauri::command]
pub fn clear_clipboard_if_unchanged(app: AppHandle, expected: String) -> Result<(), VaultError> {
    match app.clipboard().read_text() {
        Ok(current) if current == expected => {
            let _ = app.clipboard().write_text(String::new());
        }
        _ => {}
    }
    Ok(())
}
