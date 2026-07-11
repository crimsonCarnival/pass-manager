use argon2::{Algorithm, Argon2, Params, Version};
use rand::RngCore;
use thiserror::Error;

pub const ARGON2_MEM_KIB: u32 = 65536; // 64 MiB
pub const ARGON2_ITERATIONS: u32 = 3;
pub const ARGON2_PARALLELISM: u32 = 4;
pub const SALT_LEN: usize = 16;
pub const KEY_LEN: usize = 32;

#[derive(Debug, Error)]
pub enum KdfError {
    #[error("key derivation failed")]
    DerivationFailed,
}

pub fn generate_salt() -> [u8; SALT_LEN] {
    let mut salt = [0u8; SALT_LEN];
    rand::rngs::OsRng.fill_bytes(&mut salt);
    salt
}

pub fn derive_key(password: &str, salt: &[u8]) -> Result<[u8; KEY_LEN], KdfError> {
    derive_key_with_params(password, salt, ARGON2_MEM_KIB, ARGON2_ITERATIONS, ARGON2_PARALLELISM)
}

/// Derives a key using explicit Argon2id parameters, so a vault's stored
/// per-vault params (not necessarily today's module constants) are what
/// actually get used to unlock it.
pub fn derive_key_with_params(
    password: &str,
    salt: &[u8],
    mem_kib: u32,
    iterations: u32,
    parallelism: u32,
) -> Result<[u8; KEY_LEN], KdfError> {
    let params = Params::new(mem_kib, iterations, parallelism, Some(KEY_LEN))
        .map_err(|_| KdfError::DerivationFailed)?;
    let argon2 = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut key = [0u8; KEY_LEN];
    argon2
        .hash_password_into(password.as_bytes(), salt, &mut key)
        .map_err(|_| KdfError::DerivationFailed)?;
    Ok(key)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn derive_key_is_deterministic_for_same_password_and_salt() {
        let salt = generate_salt();
        let key1 = derive_key("correct-horse-battery", &salt).unwrap();
        let key2 = derive_key("correct-horse-battery", &salt).unwrap();
        assert_eq!(key1, key2);
    }

    #[test]
    fn derive_key_differs_for_different_passwords() {
        let salt = generate_salt();
        let key1 = derive_key("password-one", &salt).unwrap();
        let key2 = derive_key("password-two", &salt).unwrap();
        assert_ne!(key1, key2);
    }

    #[test]
    fn derive_key_differs_for_different_salts() {
        let key1 = derive_key("same-password", &generate_salt()).unwrap();
        let key2 = derive_key("same-password", &generate_salt()).unwrap();
        assert_ne!(key1, key2);
    }

    #[test]
    fn generate_salt_is_random_across_calls() {
        let a = generate_salt();
        let b = generate_salt();
        assert_ne!(a, b);
    }
}
