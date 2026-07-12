import { invoke } from "@tauri-apps/api/core";
import type {
  BackupEntry,
  BreachStatusEntry,
  CreditCardSecrets,
  GeneratedPassword,
  GeneratorOptions,
  HealthReport,
  ImportSummary,
  ItemDetail,
  ItemInput,
  ItemSummary,
  NewItemInput,
  PasswordHistoryEntry,
  TotpCode,
  VaultError,
  VaultLocationInfo,
  VaultProbe,
} from "../types";

/** Type guard for the structured errors Tauri commands reject with. */
export function isVaultError(e: unknown): e is VaultError {
  return typeof e === "object" && e !== null && "kind" in e;
}

export const vaultService = {
  exists: () => invoke<VaultProbe>("vault_exists"),
  create: (masterPassword: string) =>
    invoke<void>("create_vault", { masterPassword }),
  unlock: (masterPassword: string) =>
    invoke<void>("unlock_vault", { masterPassword }),
  lock: () => invoke<void>("lock_vault"),

  listItems: () => invoke<ItemSummary[]>("list_items"),
  searchItems: (query: string) => invoke<ItemSummary[]>("search_items", { query }),
  getItem: (id: string) => invoke<ItemDetail>("get_item", { id }),
  revealPassword: (id: string) => invoke<string>("reveal_password", { id }),
  createItem: (input: NewItemInput) =>
    invoke<ItemSummary>("create_item", { input }),
  updateItem: (id: string, input: ItemInput) =>
    invoke<ItemSummary>("update_item", { id, input }),
  deleteItem: (id: string) => invoke<void>("delete_item", { id }),
  toggleFavorite: (id: string) =>
    invoke<ItemSummary>("toggle_favorite", { id }),

  listPasswordHistory: (itemId: string) =>
    invoke<PasswordHistoryEntry[]>("list_password_history", { itemId }),
  revealHistoryPassword: (historyId: string) =>
    invoke<string>("reveal_history_password", { historyId }),

  getTotpCode: (id: string) => invoke<TotpCode>("get_totp_code", { id }),
  revealTotpSecret: (id: string) => invoke<string>("reveal_totp_secret", { id }),
  revealCreditCard: (id: string) => invoke<CreditCardSecrets>("reveal_credit_card", { id }),

  generatePassword: (options: GeneratorOptions) =>
    invoke<GeneratedPassword>("generate_password", { options }),
  copySecret: (text: string) => invoke<void>("copy_secret", { text }),
  clearClipboardIfUnchanged: (expected: string) =>
    invoke<void>("clear_clipboard_if_unchanged", { expected }),

  computeHealth: () => invoke<HealthReport>("compute_health"),
  listBreachStatus: () => invoke<BreachStatusEntry[]>("list_breach_status"),
  recheckBreaches: () => invoke<BreachStatusEntry[]>("recheck_breaches"),

  getVaultLocation: () => invoke<VaultLocationInfo>("get_vault_location"),
  relocateVault: (newDir: string) => invoke<VaultProbe>("relocate_vault", { newDir }),
  pointVaultLocation: (newDir: string) =>
    invoke<VaultProbe>("point_vault_location", { newDir }),

  listBackups: () => invoke<BackupEntry[]>("list_backups"),
  createBackup: (keepVersions: number | null) =>
    invoke<BackupEntry>("create_backup", { keepVersions }),
  restoreBackup: (filename: string) =>
    invoke<VaultProbe>("restore_backup", { filename }),

  exportCsv: (destPath: string) => invoke<void>("export_csv", { destPath }),
  exportEncrypted: (masterPassword: string, destPath: string) =>
    invoke<void>("export_encrypted", { masterPassword, destPath }),
  importFile: (srcPath: string, password: string | null) =>
    invoke<ImportSummary>("import_file", { srcPath, password }),
};
