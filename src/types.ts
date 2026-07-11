// Shared domain types for the UI.

export type Section = "vault" | "generator" | "health" | "settings";

export type Theme = "light" | "dark";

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
  | "Clipboard";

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
