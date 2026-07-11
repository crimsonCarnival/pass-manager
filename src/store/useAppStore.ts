import { create } from "zustand";
import type { Section, Theme } from "../types";
import { vaultService } from "../services/vault";

const THEME_KEY = "mypsswds.theme";

export interface Toast {
  id: number;
  message: string;
}

let toastSeq = 0;

function readInitialTheme(): Theme {
  const saved = localStorage.getItem(THEME_KEY);
  if (saved === "light" || saved === "dark") return saved;
  const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  return prefersDark ? "dark" : "light";
}

/** Apply the theme to the document root so the CSS variables switch. */
export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}

export type VaultStatus = "checking" | "no-vault" | "locked" | "unlocked" | "error";

interface AppState {
  vaultStatus: VaultStatus;
  activeSection: Section;
  selectedItemId: string | null;
  theme: Theme;
  toasts: Toast[];

  // --- vault lifecycle ---
  checkVault: () => Promise<void>;
  createVault: (masterPassword: string) => Promise<void>;
  unlock: (masterPassword: string) => Promise<void>;
  lock: () => Promise<void>;

  // --- navigation ---
  setSection: (section: Section) => void;
  selectItem: (id: string | null) => void;

  // --- theme ---
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;

  // --- toasts ---
  pushToast: (message: string) => void;
  dismissToast: (id: number) => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  vaultStatus: "checking",
  activeSection: "vault",
  selectedItemId: null,
  theme: readInitialTheme(),
  toasts: [],

  checkVault: async () => {
    try {
      const exists = await vaultService.exists();
      set({ vaultStatus: exists ? "locked" : "no-vault" });
    } catch {
      set({ vaultStatus: "error" });
    }
  },

  createVault: async (masterPassword) => {
    await vaultService.create(masterPassword);
    set({ vaultStatus: "unlocked" });
  },

  unlock: async (masterPassword) => {
    await vaultService.unlock(masterPassword);
    set({ vaultStatus: "unlocked" });
  },

  lock: async () => {
    await vaultService.lock();
    set({ vaultStatus: "locked", selectedItemId: null });
  },

  setSection: (section) => set({ activeSection: section }),
  selectItem: (id) => set({ selectedItemId: id }),

  toggleTheme: () => {
    const next: Theme = get().theme === "dark" ? "light" : "dark";
    get().setTheme(next);
  },

  setTheme: (theme) => {
    localStorage.setItem(THEME_KEY, theme);
    applyTheme(theme);
    set({ theme });
  },

  pushToast: (message) => {
    const id = ++toastSeq;
    set((s) => ({ toasts: [...s.toasts, { id, message }] }));
    setTimeout(() => get().dismissToast(id), 2600);
  },

  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
