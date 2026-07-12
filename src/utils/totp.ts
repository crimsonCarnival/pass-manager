import type { TotpInput } from "../types";

const ALGORITHMS = ["SHA1", "SHA256", "SHA512"] as const;

function isAlgorithm(v: string): v is TotpInput["algorithm"] {
  return (ALGORITHMS as readonly string[]).includes(v);
}

/**
 * Accepts either a pasted `otpauth://totp/...` URI (parsed for secret +
 * any non-default algorithm/digits/period) or a raw base32 secret typed
 * directly, with standard defaults (SHA1, 6 digits, 30s).
 */
export function parseTotpEntry(raw: string): TotpInput | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.toLowerCase().startsWith("otpauth://")) {
    try {
      const url = new URL(trimmed);
      const secret = url.searchParams.get("secret");
      if (!secret) return null;
      const algorithmParam = url.searchParams.get("algorithm")?.toUpperCase() ?? "SHA1";
      const digitsParam = Number(url.searchParams.get("digits") ?? "6");
      const periodParam = Number(url.searchParams.get("period") ?? "30");
      return {
        secret,
        algorithm: isAlgorithm(algorithmParam) ? algorithmParam : "SHA1",
        digits: Number.isFinite(digitsParam) && digitsParam > 0 ? digitsParam : 6,
        period: Number.isFinite(periodParam) && periodParam > 0 ? periodParam : 30,
      };
    } catch {
      return null;
    }
  }

  return { secret: trimmed, algorithm: "SHA1", digits: 6, period: 30 };
}
