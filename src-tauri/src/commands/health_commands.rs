use std::collections::HashMap;

use sha1::{Digest, Sha1};
use tauri::State;

use super::vault_commands::with_session;
use crate::health::{self, HealthReport};
use crate::vault::model::BreachStatusEntry;
use crate::vault::repository;
use crate::vault::session::SessionState;
use crate::vault::VaultError;

#[tauri::command]
pub fn compute_health(state: State<SessionState>) -> Result<HealthReport, VaultError> {
    with_session(&state, |session| {
        let inputs = repository::list_health_inputs(&session.conn, &session.key)?;
        Ok(health::compute(&inputs))
    })
}

#[tauri::command]
pub fn list_breach_status(state: State<SessionState>) -> Result<Vec<BreachStatusEntry>, VaultError> {
    with_session(&state, |session| repository::list_breach_status(&session.conn))
}

fn sha1_hex_upper(password: &str) -> String {
    let mut hasher = Sha1::new();
    hasher.update(password.as_bytes());
    let digest = hasher.finalize();
    digest.iter().map(|b| format!("{b:02X}")).collect()
}

/// Queries the free, keyless HIBP Pwned Passwords k-anonymity range API: only
/// a 5-char hash prefix ever leaves the device, never the password or full hash.
fn check_pwned(password: &str) -> Result<bool, VaultError> {
    let hash = sha1_hex_upper(password);
    let (prefix, suffix) = hash.split_at(5);
    let url = format!("https://api.pwnedpasswords.com/range/{prefix}");

    let body = ureq::get(&url)
        .call()
        .map_err(|e| VaultError::Network(e.to_string()))?
        .into_string()
        .map_err(|e| VaultError::Network(e.to_string()))?;

    Ok(body.lines().any(|line| line.starts_with(suffix)))
}

#[tauri::command]
pub fn recheck_breaches(state: State<SessionState>) -> Result<Vec<BreachStatusEntry>, VaultError> {
    let inputs = with_session(&state, |session| {
        repository::list_health_inputs(&session.conn, &session.key)
    })?;

    let mut result_by_password: HashMap<String, Option<bool>> = HashMap::new();
    for input in &inputs {
        result_by_password
            .entry(input.password.clone())
            .or_insert_with(|| check_pwned(&input.password).ok());
    }

    let now = chrono::Utc::now().to_rfc3339();
    with_session(&state, |session| {
        for input in &inputs {
            if let Some(Some(breached)) = result_by_password.get(&input.password) {
                repository::upsert_breach_status(&session.conn, &input.item_id, *breached, &now)?;
            }
        }
        repository::list_breach_status(&session.conn)
    })
}
