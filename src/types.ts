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

export type ItemType = "login" | "secure_note" | "credit_card";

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
  itemType: ItemType;
}

export interface TotpInput {
  secret: string;
  algorithm: "SHA1" | "SHA256" | "SHA512";
  digits: number;
  period: number;
}

/** cardNumber/cvv/pin deliberately excluded — revealed on demand via
 * vaultService.revealCreditCard, same trust boundary as the password field. */
export interface CreditCardSummary {
  cardholder: string | null;
  expiry: string | null;
}

export interface CreditCardSecrets {
  cardNumber: string | null;
  cvv: string | null;
  pin: string | null;
}

export interface CreditCardInput {
  cardholder: string | null;
  cardNumber: string | null;
  expiry: string | null;
  cvv: string | null;
  pin: string | null;
}

export interface CustomFieldEntry {
  id: string;
  label: string;
  value: string;
  hidden: boolean;
}

export interface CustomFieldInput {
  label: string;
  value: string;
  hidden: boolean;
}

/** Adds the fields that require decryption. Password is deliberately excluded
 * here — it's only decrypted on explicit reveal, via `vaultService.revealPassword`. */
export interface ItemDetail extends ItemSummary {
  username: string | null;
  email: string | null;
  notes: string | null;
  hasTotp: boolean;
  creditCard: CreditCardSummary | null;
  customFields: CustomFieldEntry[];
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
  itemType: ItemType;
  creditCard: CreditCardInput | null;
  customFields: CustomFieldInput[];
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
  /** Non-null replaces all credit card fields at once; null keeps them unchanged. */
  creditCard: CreditCardInput | null;
  /** Full replacement set — always overwrites the previous custom fields. */
  customFields: CustomFieldInput[];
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
