use serde::Serialize;

const OLD_PASSWORD_DAYS: i64 = 365;
const WEAK_ENTROPY_BITS: f64 = 36.0;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemHealth {
    pub item_id: String,
    pub title: String,
    pub weak: bool,
    pub reused: bool,
    pub old: bool,
    pub entropy_bits: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthReport {
    pub score: u8,
    pub weak_count: u32,
    pub reused_count: u32,
    pub old_count: u32,
    pub avg_length: f64,
    pub avg_entropy_bits: f64,
    /// Items with at least one flag, worst (most flags) first.
    pub offenders: Vec<ItemHealth>,
}

/// A single item's plaintext password plus the metadata needed to score it.
pub struct HealthInput {
    pub item_id: String,
    pub title: String,
    pub password: String,
    pub password_changed_at: String,
}

fn effective_charset_size(password: &str) -> f64 {
    let mut size: f64 = 0.0;
    if password.chars().any(|c| c.is_ascii_uppercase()) {
        size += 26.0;
    }
    if password.chars().any(|c| c.is_ascii_lowercase()) {
        size += 26.0;
    }
    if password.chars().any(|c| c.is_ascii_digit()) {
        size += 10.0;
    }
    if password.chars().any(|c| !c.is_ascii_alphanumeric()) {
        size += 32.0;
    }
    size.max(1.0)
}

fn entropy_bits(password: &str) -> f64 {
    password.len() as f64 * effective_charset_size(password).log2()
}

fn is_old(password_changed_at: &str, now: chrono::DateTime<chrono::Utc>) -> bool {
    match chrono::DateTime::parse_from_rfc3339(password_changed_at) {
        Ok(changed) => (now - changed.with_timezone(&chrono::Utc)).num_days() > OLD_PASSWORD_DAYS,
        Err(_) => false,
    }
}

/// Deducts points proportional to the *fraction* of the vault affected by
/// each offense, not raw counts — 2 weak passwords in a 3-item vault should
/// hurt far more than 2 in a 200-item one. Weights are out of 100 and reflect
/// relative severity: a weak password is directly crackable (worst), a
/// reused one multiplies blast radius if one site leaks (next worst), an old
/// one is a softer hygiene issue (least severe). A vault where every item
/// hits every category bottoms out at 0.
fn score_from_counts(total_items: u32, weak: u32, reused: u32, old: u32) -> u8 {
    if total_items == 0 {
        return 100;
    }
    const WEAK_WEIGHT: f64 = 45.0;
    const REUSED_WEIGHT: f64 = 35.0;
    const OLD_WEIGHT: f64 = 20.0;

    let total = total_items as f64;
    let penalty = (weak as f64 / total) * WEAK_WEIGHT
        + (reused as f64 / total) * REUSED_WEIGHT
        + (old as f64 / total) * OLD_WEIGHT;

    (100.0 - penalty).round().clamp(0.0, 100.0) as u8
}

pub fn compute(inputs: &[HealthInput]) -> HealthReport {
    let now = chrono::Utc::now();

    let mut password_counts: std::collections::HashMap<&str, u32> = std::collections::HashMap::new();
    for input in inputs {
        *password_counts.entry(input.password.as_str()).or_insert(0) += 1;
    }

    let mut offenders = Vec::new();
    let mut weak_count = 0;
    let mut reused_count = 0;
    let mut old_count = 0;
    let mut total_length = 0usize;
    let mut total_entropy = 0.0;

    for input in inputs {
        let bits = entropy_bits(&input.password);
        let weak = bits < WEAK_ENTROPY_BITS;
        let reused = password_counts.get(input.password.as_str()).copied().unwrap_or(0) > 1;
        let old = is_old(&input.password_changed_at, now);

        if weak {
            weak_count += 1;
        }
        if reused {
            reused_count += 1;
        }
        if old {
            old_count += 1;
        }
        total_length += input.password.len();
        total_entropy += bits;

        if weak || reused || old {
            offenders.push(ItemHealth {
                item_id: input.item_id.clone(),
                title: input.title.clone(),
                weak,
                reused,
                old,
                entropy_bits: bits,
            });
        }
    }

    offenders.sort_by_key(|o| std::cmp::Reverse(o.weak as u8 + o.reused as u8 + o.old as u8));

    let count = inputs.len().max(1) as f64;
    HealthReport {
        score: score_from_counts(inputs.len() as u32, weak_count, reused_count, old_count),
        weak_count,
        reused_count,
        old_count,
        avg_length: total_length as f64 / count,
        avg_entropy_bits: total_entropy / count,
        offenders,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(id: &str, password: &str, changed_days_ago: i64) -> HealthInput {
        let changed_at = (chrono::Utc::now() - chrono::Duration::days(changed_days_ago)).to_rfc3339();
        HealthInput {
            item_id: id.into(),
            title: id.into(),
            password: password.into(),
            password_changed_at: changed_at,
        }
    }

    #[test]
    fn flags_weak_short_password() {
        let report = compute(&[input("a", "abc123", 1)]);
        assert_eq!(report.weak_count, 1);
        assert!(report.offenders[0].weak);
    }

    #[test]
    fn flags_strong_password_as_not_weak() {
        let report = compute(&[input("a", "Tr0ub4dor&3xtraLength!", 1)]);
        assert_eq!(report.weak_count, 0);
    }

    #[test]
    fn flags_reused_passwords_in_both_directions() {
        let report = compute(&[
            input("a", "same-password-123", 1),
            input("b", "same-password-123", 1),
            input("c", "different-one-456", 1),
        ]);
        assert_eq!(report.reused_count, 2);
    }

    #[test]
    fn flags_old_password() {
        let report = compute(&[input("a", "Tr0ub4dor&3xtraLength!", 400)]);
        assert_eq!(report.old_count, 1);
    }

    #[test]
    fn does_not_flag_recent_password_as_old() {
        let report = compute(&[input("a", "Tr0ub4dor&3xtraLength!", 10)]);
        assert_eq!(report.old_count, 0);
    }

    #[test]
    fn all_clean_passwords_score_100() {
        let report = compute(&[
            input("a", "Tr0ub4dor&3xtraLength!", 1),
            input("b", "AnotherStr0ng!Passw0rd", 1),
        ]);
        assert_eq!(report.score, 100);
    }

    #[test]
    fn every_item_bad_in_every_way_scores_zero() {
        let report = compute(&[input("a", "weak", 400), input("b", "weak", 400)]);
        assert_eq!(report.score, 0);
    }

    #[test]
    fn same_offense_count_hurts_more_in_a_smaller_vault() {
        let small = compute(&[input("a", "weak", 1), input("b", "Tr0ub4dor&3xtraLength!", 1)]);
        let large = compute(&[
            input("a", "weak", 1),
            input("b", "Tr0ub4dor&3xtraLength!", 1),
            input("c", "Tr0ub4dor&3xtraLength!2", 1),
            input("d", "Tr0ub4dor&3xtraLength!3", 1),
        ]);
        assert!(small.score < large.score);
    }

    #[test]
    fn empty_vault_scores_100() {
        let report = compute(&[]);
        assert_eq!(report.score, 100);
    }

    #[test]
    fn offenders_excludes_clean_items() {
        let report = compute(&[
            input("a", "Tr0ub4dor&3xtraLength!", 1),
            input("b", "weak", 1),
        ]);
        assert_eq!(report.offenders.len(), 1);
        assert_eq!(report.offenders[0].item_id, "b");
    }

    #[test]
    fn averages_are_computed_across_all_items() {
        let report = compute(&[input("a", "abcd1234", 1), input("b", "abcdabcd12345678", 1)]);
        assert_eq!(report.avg_length, 12.0);
    }
}
