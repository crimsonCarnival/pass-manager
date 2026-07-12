mod backup;
mod commands;
mod crypto;
mod generator;
mod health;
mod importexport;
mod portable;
mod totp;
mod vault;

use vault::session::new_session_state;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_os::init());

    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_autostart::init(
        tauri_plugin_autostart::MacosLauncher::LaunchAgent,
        None,
    ));

    builder
        .manage(new_session_state())
        .invoke_handler(tauri::generate_handler![
            commands::vault_exists,
            commands::create_vault,
            commands::unlock_vault,
            commands::lock_vault,
            commands::list_items,
            commands::search_items,
            commands::get_item,
            commands::reveal_password,
            commands::create_item,
            commands::update_item,
            commands::delete_item,
            commands::toggle_favorite,
            commands::list_password_history,
            commands::reveal_history_password,
            commands::get_totp_code,
            commands::reveal_totp_secret,
            commands::reveal_credit_card,
            commands::generate_password,
            commands::copy_secret,
            commands::clear_clipboard_if_unchanged,
            commands::compute_health,
            commands::list_breach_status,
            commands::recheck_breaches,
            commands::get_vault_location,
            commands::relocate_vault,
            commands::point_vault_location,
            commands::list_backups,
            commands::create_backup,
            commands::restore_backup,
            commands::export_csv,
            commands::export_encrypted,
            commands::import_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
