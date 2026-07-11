mod commands;
mod crypto;
mod vault;

use vault::session::new_session_state;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(new_session_state())
        .invoke_handler(tauri::generate_handler![
            commands::vault_exists,
            commands::create_vault,
            commands::unlock_vault,
            commands::lock_vault,
            commands::list_items,
            commands::get_item,
            commands::reveal_password,
            commands::create_item,
            commands::update_item,
            commands::delete_item,
            commands::toggle_favorite,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
