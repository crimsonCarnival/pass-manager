import { invoke } from "@tauri-apps/api/core";
import type {
  ItemDetail,
  ItemInput,
  ItemSummary,
  NewItemInput,
  VaultError,
} from "../types";

/** Type guard for the structured errors Tauri commands reject with. */
export function isVaultError(e: unknown): e is VaultError {
  return typeof e === "object" && e !== null && "kind" in e;
}

export const vaultService = {
  exists: () => invoke<boolean>("vault_exists"),
  create: (masterPassword: string) =>
    invoke<void>("create_vault", { masterPassword }),
  unlock: (masterPassword: string) =>
    invoke<void>("unlock_vault", { masterPassword }),
  lock: () => invoke<void>("lock_vault"),

  listItems: () => invoke<ItemSummary[]>("list_items"),
  getItem: (id: string) => invoke<ItemDetail>("get_item", { id }),
  revealPassword: (id: string) => invoke<string>("reveal_password", { id }),
  createItem: (input: NewItemInput) =>
    invoke<ItemSummary>("create_item", { input }),
  updateItem: (id: string, input: ItemInput) =>
    invoke<ItemSummary>("update_item", { id, input }),
  deleteItem: (id: string) => invoke<void>("delete_item", { id }),
  toggleFavorite: (id: string) =>
    invoke<ItemSummary>("toggle_favorite", { id }),
};
