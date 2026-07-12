use data_encoding::BASE32;
use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use sha1::Sha1;
use sha2::{Sha256, Sha512};

use crate::vault::VaultError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum Algorithm {
    Sha1,
    Sha256,
    Sha512,
}

impl Algorithm {
    pub fn as_str(&self) -> &'static str {
        match self {
            Algorithm::Sha1 => "SHA1",
            Algorithm::Sha256 => "SHA256",
            Algorithm::Sha512 => "SHA512",
        }
    }

    pub fn parse(s: &str) -> Result<Self, VaultError> {
        match s.to_ascii_uppercase().as_str() {
            "SHA1" => Ok(Algorithm::Sha1),
            "SHA256" => Ok(Algorithm::Sha256),
            "SHA512" => Ok(Algorithm::Sha512),
            other => Err(VaultError::Generator(format!("unsupported TOTP algorithm: {other}"))),
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TotpCode {
    pub code: String,
    pub seconds_remaining: u32,
    pub period: u32,
}

/// Accepts base32 with or without padding, spaces, or dashes (how sites and
/// authenticator exports commonly format secrets for display).
pub fn decode_secret(raw: &str) -> Result<Vec<u8>, VaultError> {
    let cleaned: String = raw
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '-')
        .collect::<String>()
        .to_ascii_uppercase();

    let padded = match cleaned.len() % 8 {
        0 => cleaned,
        n => cleaned + &"=".repeat(8 - n),
    };

    BASE32
        .decode(padded.as_bytes())
        .map_err(|e| VaultError::Generator(format!("invalid TOTP secret: {e}")))
}

fn hmac_digest(algorithm: Algorithm, secret: &[u8], message: &[u8; 8]) -> Vec<u8> {
    match algorithm {
        Algorithm::Sha1 => {
            let mut mac = Hmac::<Sha1>::new_from_slice(secret).expect("HMAC accepts any key length");
            mac.update(message);
            mac.finalize().into_bytes().to_vec()
        }
        Algorithm::Sha256 => {
            let mut mac = Hmac::<Sha256>::new_from_slice(secret).expect("HMAC accepts any key length");
            mac.update(message);
            mac.finalize().into_bytes().to_vec()
        }
        Algorithm::Sha512 => {
            let mut mac = Hmac::<Sha512>::new_from_slice(secret).expect("HMAC accepts any key length");
            mac.update(message);
            mac.finalize().into_bytes().to_vec()
        }
    }
}

/// RFC 4226 HOTP dynamic truncation + RFC 6238 TOTP counter derivation.
pub fn generate_code(
    secret: &[u8],
    algorithm: Algorithm,
    digits: u32,
    period: u64,
    unix_time: u64,
) -> String {
    let counter = (unix_time / period).to_be_bytes();
    let digest = hmac_digest(algorithm, secret, &counter);

    let offset = (digest[digest.len() - 1] & 0x0f) as usize;
    let truncated = ((digest[offset] as u32 & 0x7f) << 24)
        | ((digest[offset + 1] as u32 & 0xff) << 16)
        | ((digest[offset + 2] as u32 & 0xff) << 8)
        | (digest[offset + 3] as u32 & 0xff);

    let code = truncated % 10u32.pow(digits);
    format!("{code:0width$}", width = digits as usize)
}

pub fn code_for_now(
    secret: &[u8],
    algorithm: Algorithm,
    digits: u32,
    period: u32,
) -> TotpCode {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .expect("system clock is after 1970")
        .as_secs();
    let code = generate_code(secret, algorithm, digits, period as u64, now);
    let seconds_remaining = (period as u64 - (now % period as u64)) as u32;
    TotpCode { code, seconds_remaining, period }
}

#[cfg(test)]
mod tests {
    use super::*;

    // RFC 6238 Appendix B test vectors. Secrets are the ASCII strings
    // "12345678901234567890" (SHA1, 20 bytes), repeated to 32/64 bytes for
    // SHA256/SHA512 as specified by the RFC.
    const SECRET_SHA1: &[u8] = b"12345678901234567890";
    const SECRET_SHA256: &[u8] = b"12345678901234567890123456789012";
    const SECRET_SHA512: &[u8] =
        b"1234567890123456789012345678901234567890123456789012345678901234";

    #[test]
    fn rfc6238_sha1_vector_at_59_seconds() {
        assert_eq!(generate_code(SECRET_SHA1, Algorithm::Sha1, 8, 30, 59), "94287082");
    }

    #[test]
    fn rfc6238_sha256_vector_at_59_seconds() {
        assert_eq!(generate_code(SECRET_SHA256, Algorithm::Sha256, 8, 30, 59), "46119246");
    }

    #[test]
    fn rfc6238_sha512_vector_at_59_seconds() {
        assert_eq!(generate_code(SECRET_SHA512, Algorithm::Sha512, 8, 30, 59), "90693936");
    }

    #[test]
    fn rfc6238_sha1_vector_at_1111111109_seconds() {
        assert_eq!(
            generate_code(SECRET_SHA1, Algorithm::Sha1, 8, 30, 1_111_111_109),
            "07081804"
        );
    }

    #[test]
    fn rfc6238_sha1_vector_at_2000000000_seconds() {
        assert_eq!(
            generate_code(SECRET_SHA1, Algorithm::Sha1, 8, 30, 2_000_000_000),
            "69279037"
        );
    }

    #[test]
    fn six_digit_truncates_the_eight_digit_result() {
        let eight = generate_code(SECRET_SHA1, Algorithm::Sha1, 8, 30, 59);
        let six = generate_code(SECRET_SHA1, Algorithm::Sha1, 6, 30, 59);
        assert_eq!(six, &eight[2..]);
    }

    #[test]
    fn decode_secret_accepts_spaces_dashes_and_missing_padding() {
        let a = decode_secret("JBSWY3DPEHPK3PXP").unwrap();
        let b = decode_secret("jbsw y3dp-ehpk-3pxp").unwrap();
        assert_eq!(a, b);
    }

    #[test]
    fn decode_secret_rejects_invalid_base32() {
        assert!(decode_secret("not-valid-base32!!!").is_err());
    }

    #[test]
    fn algorithm_parse_round_trips_through_as_str() {
        for a in [Algorithm::Sha1, Algorithm::Sha256, Algorithm::Sha512] {
            assert_eq!(Algorithm::parse(a.as_str()).unwrap(), a);
        }
    }
}
