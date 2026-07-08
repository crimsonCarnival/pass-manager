// Shared domain types for the UI shell.
// NOTE: skeleton slice — only the Login item is modeled. Other secret types
// (cards, notes, SSH keys, TOTP, etc.) arrive in later slices.

export type Section = "vault" | "generator" | "health" | "settings";

export type Theme = "light" | "dark";

export type VaultCategory =
  | "Personal"
  | "Work"
  | "Finance"
  | "Shopping"
  | "Gaming";

/**
 * A single login entry as the UI consumes it.
 *
 * IMPORTANT (skeleton): `password` here is mock plaintext for display only.
 * In the real app the frontend never receives plaintext — the Rust backend
 * decrypts on demand and returns it through a narrow Tauri command. This shape
 * exists purely to drive the read-only mock list.
 */
export interface LoginItem {
  id: string;
  title: string;
  username: string;
  email?: string;
  website?: string;
  password: string; // mock-only, see note above
  category: VaultCategory;
  tags: string[];
  favorite: boolean;
  createdAt: string; // ISO date
  modifiedAt: string; // ISO date
}
