// Shared domain types for the UI.

export type Section = "vault" | "generator" | "health" | "settings";

export type Theme = "light" | "dark";

export type AccentColor = "indigo" | "blue" | "green" | "purple" | "rose" | "amber";

export type FontSize = "small" | "default" | "large";

export type VaultCategory =
  | "Personal"
  | "Work"
  | "Finance"
  | "Shopping"
  | "Gaming";

/** Plaintext-only fields — safe to list/search/sort without decrypting anything. */
export interface ItemSummary {
  id: string;
  title: string;
  website: string | null;
  category: string;
  tags: string[];
  favorite: boolean;
  createdAt: string;
  modifiedAt: string;
}

/** Adds the fields that require decryption. Password is deliberately excluded
 * here — it's only decrypted on explicit reveal, via `vaultService.revealPassword`. */
export interface ItemDetail extends ItemSummary {
  username: string | null;
  email: string | null;
  notes: string | null;
  hasTotp: boolean;
}

export interface TotpInput {
  secret: string;
  algorithm: "SHA1" | "SHA256" | "SHA512";
  digits: number;
  period: number;
}

export interface NewItemInput {
  title: string;
  website: string | null;
  category: VaultCategory;
  tags: string[];
  username: string | null;
  email: string | null;
  password: string;
  notes: string | null;
  totp: TotpInput | null;
}

export interface ItemInput {
  title: string;
  website: string | null;
  category: VaultCategory;
  tags: string[];
  favorite: boolean;
  username: string | null;
  email: string | null;
  /** null = keep the existing password unchanged. */
  password: string | null;
  notes: string | null;
  /** Non-null replaces/sets the TOTP secret. null + removeTotp: false means unchanged. */
  totp: TotpInput | null;
  removeTotp: boolean;
}

export interface TotpCode {
  code: string;
  secondsRemaining: number;
  period: number;
}

export type VaultErrorKind =
  | "Locked"
  | "WrongPassword"
  | "AlreadyExists"
  | "NotFound"
  | "Io"
  | "Db"
  | "Crypto"
  | "Generator"
  | "Clipboard"
  | "Network"
  | "LocationUnavailable"
  | "PasswordRequired";

export interface VaultError {
  kind: VaultErrorKind;
  message?: string;
}

export interface PasswordHistoryEntry {
  id: string;
  changedAt: string;
}

export interface GeneratorOptions {
  length: number;
  uppercase: boolean;
  lowercase: boolean;
  numbers: boolean;
  symbols: boolean;
  excludeAmbiguous: boolean;
}

export interface GeneratedPassword {
  password: string;
  entropyBits: number;
  strengthLabel: "Weak" | "Fair" | "Good" | "Strong" | "Excellent";
}

export interface ItemHealth {
  itemId: string;
  title: string;
  weak: boolean;
  reused: boolean;
  old: boolean;
  entropyBits: number;
}

export interface HealthReport {
  score: number;
  weakCount: number;
  reusedCount: number;
  oldCount: number;
  avgLength: number;
  avgEntropyBits: number;
  offenders: ItemHealth[];
}

export interface BreachStatusEntry {
  itemId: string;
  breached: boolean;
  checkedAt: string;
}

export interface VaultProbe {
  exists: boolean;
  usingFallback: boolean;
}

export interface VaultLocationInfo {
  dir: string;
  isDefault: boolean;
}

export interface BackupEntry {
  filename: string;
  createdAt: string;
}

export interface ImportSummary {
  imported: number;
  skipped: number;
}
