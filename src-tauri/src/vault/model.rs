use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemSummary {
    pub id: String,
    pub title: String,
    pub website: Option<String>,
    pub category: String,
    pub tags: Vec<String>,
    pub favorite: bool,
    pub created_at: String,
    pub modified_at: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemDetail {
    pub id: String,
    pub title: String,
    pub website: Option<String>,
    pub category: String,
    pub tags: Vec<String>,
    pub favorite: bool,
    pub created_at: String,
    pub modified_at: String,
    pub username: Option<String>,
    pub email: Option<String>,
    pub notes: Option<String>,
    pub has_totp: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TotpInput {
    pub secret: String,
    pub algorithm: String,
    pub digits: u32,
    pub period: u32,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewItemInput {
    pub title: String,
    pub website: Option<String>,
    pub category: String,
    pub tags: Vec<String>,
    pub username: Option<String>,
    pub email: Option<String>,
    pub password: String,
    pub notes: Option<String>,
    pub totp: Option<TotpInput>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemInput {
    pub title: String,
    pub website: Option<String>,
    pub category: String,
    pub tags: Vec<String>,
    pub favorite: bool,
    pub username: Option<String>,
    pub email: Option<String>,
    /// `None` means "keep the existing password unchanged" — update_item only
    /// re-encrypts the password column when this is `Some`.
    pub password: Option<String>,
    pub notes: Option<String>,
    /// `Some` replaces/sets the TOTP secret. `None` + `remove_totp: false`
    /// means "keep existing TOTP unchanged".
    pub totp: Option<TotpInput>,
    pub remove_totp: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PasswordHistoryEntry {
    pub id: String,
    pub changed_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BreachStatusEntry {
    pub item_id: String,
    pub breached: bool,
    pub checked_at: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn item_summary_serializes_with_camel_case_keys() {
        let summary = ItemSummary {
            id: "1".into(),
            title: "GitHub".into(),
            website: Some("github.com".into()),
            category: "Work".into(),
            tags: vec!["dev".into()],
            favorite: true,
            created_at: "2026-01-01T00:00:00Z".into(),
            modified_at: "2026-01-01T00:00:00Z".into(),
        };
        let json = serde_json::to_string(&summary).unwrap();
        assert!(json.contains("\"createdAt\""));
        assert!(json.contains("\"modifiedAt\""));
        assert!(!json.contains("created_at"));
    }
}
