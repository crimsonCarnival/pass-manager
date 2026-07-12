use serde::Serialize;

#[derive(Debug, Serialize)]
#[serde(tag = "kind", content = "message")]
pub enum VaultError {
    Locked,
    WrongPassword,
    AlreadyExists,
    NotFound,
    Io(String),
    Db(String),
    Crypto(String),
    Generator(String),
    Clipboard(String),
    Network(String),
    LocationUnavailable(String),
    /// The file being imported is encrypted and no password was supplied yet
    /// — distinct from `WrongPassword`, which means one *was* tried and failed.
    PasswordRequired,
}

impl std::fmt::Display for VaultError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            VaultError::Locked => write!(f, "vault is locked"),
            VaultError::WrongPassword => write!(f, "incorrect master password"),
            VaultError::AlreadyExists => write!(f, "vault already exists"),
            VaultError::NotFound => write!(f, "item not found"),
            VaultError::Io(m) => write!(f, "io error: {m}"),
            VaultError::Db(m) => write!(f, "database error: {m}"),
            VaultError::Crypto(m) => write!(f, "crypto error: {m}"),
            VaultError::Generator(m) => write!(f, "generator error: {m}"),
            VaultError::Clipboard(m) => write!(f, "clipboard error: {m}"),
            VaultError::Network(m) => write!(f, "network error: {m}"),
            VaultError::LocationUnavailable(m) => write!(f, "vault location unavailable: {m}"),
            VaultError::PasswordRequired => write!(f, "this file needs a password to import"),
        }
    }
}

impl std::error::Error for VaultError {}

impl From<std::io::Error> for VaultError {
    fn from(e: std::io::Error) -> Self {
        VaultError::Io(e.to_string())
    }
}

impl From<rusqlite::Error> for VaultError {
    fn from(e: rusqlite::Error) -> Self {
        VaultError::Db(e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unit_variant_serializes_without_message_field() {
        let json = serde_json::to_string(&VaultError::Locked).unwrap();
        assert_eq!(json, r#"{"kind":"Locked"}"#);
    }

    #[test]
    fn tuple_variant_serializes_with_message_field() {
        let json = serde_json::to_string(&VaultError::Db("boom".into())).unwrap();
        assert_eq!(json, r#"{"kind":"Db","message":"boom"}"#);
    }
}
