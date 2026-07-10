use std::sync::Mutex;

use rusqlite::Connection;
use zeroize::Zeroizing;

pub struct VaultSession {
    pub key: Zeroizing<[u8; 32]>,
    pub conn: Connection,
}

pub type SessionState = Mutex<Option<VaultSession>>;

pub fn new_session_state() -> SessionState {
    Mutex::new(None)
}

#[cfg(test)]
mod tests {
    use zeroize::Zeroize;

    /// Best-effort regression check: proves the zeroize crate actually clears
    /// the bytes we ask it to clear. We can't safely inspect freed heap memory
    /// from a Rust test (that would be UB), so this documents and locks in the
    /// mechanism `lock_vault` relies on rather than the post-free memory state.
    #[test]
    fn zeroize_clears_key_bytes() {
        let mut key = [0xAAu8; 32];
        key.zeroize();
        assert_eq!(key, [0u8; 32]);
    }
}
