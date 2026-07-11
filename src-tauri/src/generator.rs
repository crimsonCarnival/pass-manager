use rand::{rngs::OsRng, seq::SliceRandom};
use serde::{Deserialize, Serialize};

use crate::vault::VaultError;

const AMBIGUOUS: &str = "Il1O0";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GeneratorOptions {
    pub length: u8,
    pub uppercase: bool,
    pub lowercase: bool,
    pub numbers: bool,
    pub symbols: bool,
    pub exclude_ambiguous: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GeneratedPassword {
    pub password: String,
    pub entropy_bits: f64,
    pub strength_label: String,
}

fn class_chars(kind: &str, exclude_ambiguous: bool) -> Vec<char> {
    let raw = match kind {
        "uppercase" => "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
        "lowercase" => "abcdefghijklmnopqrstuvwxyz",
        "numbers" => "0123456789",
        "symbols" => "!@#$%^&*()-_=+[]{}<>?",
        _ => unreachable!(),
    };
    raw.chars()
        .filter(|c| !exclude_ambiguous || !AMBIGUOUS.contains(*c))
        .collect()
}

fn strength_label(entropy_bits: f64) -> &'static str {
    if entropy_bits < 28.0 {
        "Weak"
    } else if entropy_bits < 36.0 {
        "Fair"
    } else if entropy_bits < 60.0 {
        "Good"
    } else if entropy_bits < 80.0 {
        "Strong"
    } else {
        "Excellent"
    }
}

pub fn generate(options: &GeneratorOptions) -> Result<GeneratedPassword, VaultError> {
    if !(8..=64).contains(&options.length) {
        return Err(VaultError::Generator(
            "length must be between 8 and 64".into(),
        ));
    }

    let mut classes: Vec<Vec<char>> = Vec::new();
    for (flag, kind) in [
        (options.uppercase, "uppercase"),
        (options.lowercase, "lowercase"),
        (options.numbers, "numbers"),
        (options.symbols, "symbols"),
    ] {
        if flag {
            let chars = class_chars(kind, options.exclude_ambiguous);
            if chars.is_empty() {
                return Err(VaultError::Generator(
                    "no characters available after excluding ambiguous ones".into(),
                ));
            }
            classes.push(chars);
        }
    }
    if classes.is_empty() {
        return Err(VaultError::Generator(
            "select at least one character class".into(),
        ));
    }

    let mut rng = OsRng;
    let full_charset: Vec<char> = classes.iter().flatten().copied().collect();
    let charset_size = full_charset.len();

    let mut password: Vec<char> = Vec::with_capacity(options.length as usize);
    for chars in &classes {
        password.push(*chars.choose(&mut rng).expect("class is non-empty"));
    }
    while password.len() < options.length as usize {
        password.push(*full_charset.choose(&mut rng).expect("charset is non-empty"));
    }
    password.shuffle(&mut rng);

    let entropy_bits = options.length as f64 * (charset_size as f64).log2();

    Ok(GeneratedPassword {
        password: password.into_iter().collect(),
        entropy_bits,
        strength_label: strength_label(entropy_bits).to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn opts(length: u8) -> GeneratorOptions {
        GeneratorOptions {
            length,
            uppercase: true,
            lowercase: true,
            numbers: true,
            symbols: true,
            exclude_ambiguous: false,
        }
    }

    #[test]
    fn generates_requested_length() {
        let result = generate(&opts(20)).unwrap();
        assert_eq!(result.password.len(), 20);
    }

    #[test]
    fn rejects_length_outside_bounds() {
        assert!(generate(&opts(7)).is_err());
        assert!(generate(&opts(65)).is_err());
    }

    #[test]
    fn rejects_no_classes_selected() {
        let options = GeneratorOptions {
            length: 16,
            uppercase: false,
            lowercase: false,
            numbers: false,
            symbols: false,
            exclude_ambiguous: false,
        };
        assert!(generate(&options).is_err());
    }

    #[test]
    fn includes_at_least_one_char_from_each_selected_class() {
        for _ in 0..50 {
            let result = generate(&opts(8)).unwrap();
            assert!(result.password.chars().any(|c| c.is_ascii_uppercase()));
            assert!(result.password.chars().any(|c| c.is_ascii_lowercase()));
            assert!(result.password.chars().any(|c| c.is_ascii_digit()));
            assert!(result.password.chars().any(|c| !c.is_ascii_alphanumeric()));
        }
    }

    #[test]
    fn exclude_ambiguous_strips_ambiguous_chars() {
        let options = GeneratorOptions {
            length: 64,
            uppercase: true,
            lowercase: true,
            numbers: true,
            symbols: false,
            exclude_ambiguous: true,
        };
        let result = generate(&options).unwrap();
        assert!(!result.password.chars().any(|c| AMBIGUOUS.contains(c)));
    }

    #[test]
    fn longer_passwords_have_higher_entropy() {
        let short = generate(&opts(8)).unwrap();
        let long = generate(&opts(32)).unwrap();
        assert!(long.entropy_bits > short.entropy_bits);
    }

    #[test]
    fn two_generations_differ() {
        let a = generate(&opts(32)).unwrap();
        let b = generate(&opts(32)).unwrap();
        assert_ne!(a.password, b.password);
    }
}
