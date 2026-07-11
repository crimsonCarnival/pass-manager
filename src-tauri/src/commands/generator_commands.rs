use arboard::Clipboard;

use crate::generator::{self, GeneratedPassword, GeneratorOptions};
use crate::vault::VaultError;

#[tauri::command]
pub fn generate_password(options: GeneratorOptions) -> Result<GeneratedPassword, VaultError> {
    generator::generate(&options)
}

#[tauri::command]
pub fn copy_secret(text: String) -> Result<(), VaultError> {
    let mut clipboard = Clipboard::new().map_err(|e| VaultError::Clipboard(e.to_string()))?;
    clipboard
        .set_text(text)
        .map_err(|e| VaultError::Clipboard(e.to_string()))
}

/// Clears the clipboard only if it still holds what we put there — avoids
/// stomping on something the user copied after us.
#[tauri::command]
pub fn clear_clipboard_if_unchanged(expected: String) -> Result<(), VaultError> {
    let mut clipboard = match Clipboard::new() {
        Ok(c) => c,
        Err(_) => return Ok(()),
    };
    match clipboard.get_text() {
        Ok(current) if current == expected => {
            let _ = clipboard.set_text(String::new());
        }
        _ => {}
    }
    Ok(())
}
