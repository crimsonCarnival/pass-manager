use chacha20poly1305::aead::Aead;
use chacha20poly1305::{Key, KeyInit, XChaCha20Poly1305, XNonce};
use rand::RngCore;
use thiserror::Error;

pub const NONCE_LEN: usize = 24;

#[derive(Debug, Error)]
pub enum AeadError {
    #[error("encryption failed")]
    EncryptFailed,
    #[error("decryption failed: wrong key or tampered data")]
    DecryptFailed,
}

fn generate_nonce() -> [u8; NONCE_LEN] {
    let mut nonce = [0u8; NONCE_LEN];
    rand::rngs::OsRng.fill_bytes(&mut nonce);
    nonce
}

pub fn encrypt(key: &[u8; 32], plaintext: &[u8]) -> Result<([u8; NONCE_LEN], Vec<u8>), AeadError> {
    let cipher = XChaCha20Poly1305::new(Key::from_slice(key));
    let nonce_bytes = generate_nonce();
    let ciphertext = cipher
        .encrypt(XNonce::from_slice(&nonce_bytes), plaintext)
        .map_err(|_| AeadError::EncryptFailed)?;
    Ok((nonce_bytes, ciphertext))
}

pub fn decrypt(key: &[u8; 32], nonce: &[u8], ciphertext: &[u8]) -> Result<Vec<u8>, AeadError> {
    if nonce.len() != NONCE_LEN {
        return Err(AeadError::DecryptFailed);
    }
    let cipher = XChaCha20Poly1305::new(Key::from_slice(key));
    cipher
        .decrypt(XNonce::from_slice(nonce), ciphertext)
        .map_err(|_| AeadError::DecryptFailed)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_key() -> [u8; 32] {
        [7u8; 32]
    }

    #[test]
    fn encrypt_then_decrypt_round_trips() {
        let key = test_key();
        let (nonce, ct) = encrypt(&key, b"hunter2").unwrap();
        let pt = decrypt(&key, &nonce, &ct).unwrap();
        assert_eq!(pt, b"hunter2");
    }

    #[test]
    fn decrypt_with_wrong_key_fails() {
        let key = test_key();
        let wrong_key = [9u8; 32];
        let (nonce, ct) = encrypt(&key, b"hunter2").unwrap();
        let result = decrypt(&wrong_key, &nonce, &ct);
        assert!(matches!(result, Err(AeadError::DecryptFailed)));
    }

    #[test]
    fn decrypt_with_tampered_ciphertext_fails() {
        let key = test_key();
        let (nonce, mut ct) = encrypt(&key, b"hunter2").unwrap();
        ct[0] ^= 0xFF;
        let result = decrypt(&key, &nonce, &ct);
        assert!(matches!(result, Err(AeadError::DecryptFailed)));
    }

    #[test]
    fn nonces_are_unique_across_many_calls() {
        let key = test_key();
        let mut nonces = std::collections::HashSet::new();
        for _ in 0..200 {
            let (nonce, _) = encrypt(&key, b"x").unwrap();
            assert!(nonces.insert(nonce), "nonce collision detected");
        }
    }

    #[test]
    fn decrypt_with_wrong_length_nonce_fails() {
        let key = test_key();
        let (nonce, ct) = encrypt(&key, b"hunter2").unwrap();
        // Try with too short nonce
        let short_nonce = &nonce[..10];
        let result = decrypt(&key, short_nonce, &ct);
        assert!(matches!(result, Err(AeadError::DecryptFailed)));

        // Try with too long nonce
        let mut long_nonce = nonce.to_vec();
        long_nonce.push(0xFF);
        let result = decrypt(&key, &long_nonce, &ct);
        assert!(matches!(result, Err(AeadError::DecryptFailed)));
    }
}
