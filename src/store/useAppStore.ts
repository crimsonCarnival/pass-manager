import { create } from "zustand";
import type { Section, Theme } from "../types";
import { vaultService } from "../services/vault";

const THEME_KEY = "mypsswds.theme";
const CLIPBOARD_CLEAR_KEY = "mypsswds.clipboardClearSeconds";
const BREACH_CHECK_KEY = "mypsswds.breachCheckEnabled";
const AUTO_LOCK_KEY = "mypsswds.autoLockMinutes";
const LOCK_ON_MINIMIZE_KEY = "mypsswds.lockOnMinimize";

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

function readInitialClipboardClear(): number | null {
  const saved = localStorage.getItem(CLIPBOARD_CLEAR_KEY);
  if (saved === "off") return null;
  const n = Number(saved);
  return Number.isFinite(n) && n > 0 ? n : 30;
}

function readInitialAutoLockMinutes(): number | null {
  const saved = localStorage.getItem(AUTO_LOCK_KEY);
  if (saved === "off") return null;
  const n = Number(saved);
  return Number.isFinite(n) && n > 0 ? n : 5;
}

export type VaultStatus = "checking" | "no-vault" | "locked" | "unlocked" | "error";

interface AppState {
  vaultStatus: VaultStatus;
  activeSection: Section;
  selectedItemId: string | null;
  theme: Theme;
  toasts: Toast[];
  /** Seconds before an app-initiated clipboard write auto-clears; null = never. */
  clipboardClearSeconds: number | null;
  /** Opt-in HIBP Pwned Passwords check — default off, no network call unless enabled. */
  breachCheckEnabled: boolean;
  /** Minutes of inactivity before auto-lock; null = never. */
  autoLockMinutes: number | null;
  lockOnMinimize: boolean;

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

  // --- clipboard ---
  setClipboardClearSeconds: (seconds: number | null) => void;
  copyToClipboard: (text: string) => Promise<void>;

  // --- privacy ---
  setBreachCheckEnabled: (enabled: boolean) => void;

  // --- auto-lock ---
  setAutoLockMinutes: (minutes: number | null) => void;
  setLockOnMinimize: (enabled: boolean) => void;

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
  clipboardClearSeconds: readInitialClipboardClear(),
  breachCheckEnabled: localStorage.getItem(BREACH_CHECK_KEY) === "true",
  autoLockMinutes: readInitialAutoLockMinutes(),
  lockOnMinimize: localStorage.getItem(LOCK_ON_MINIMIZE_KEY) === "true",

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

  setClipboardClearSeconds: (seconds) => {
    localStorage.setItem(CLIPBOARD_CLEAR_KEY, seconds === null ? "off" : String(seconds));
    set({ clipboardClearSeconds: seconds });
  },

  copyToClipboard: async (text) => {
    await vaultService.copySecret(text);
    const seconds = get().clipboardClearSeconds;
    if (seconds !== null) {
      setTimeout(() => {
        void vaultService.clearClipboardIfUnchanged(text);
      }, seconds * 1000);
    }
  },

  setBreachCheckEnabled: (enabled) => {
    localStorage.setItem(BREACH_CHECK_KEY, String(enabled));
    set({ breachCheckEnabled: enabled });
  },

  setAutoLockMinutes: (minutes) => {
    localStorage.setItem(AUTO_LOCK_KEY, minutes === null ? "off" : String(minutes));
    set({ autoLockMinutes: minutes });
  },

  setLockOnMinimize: (enabled) => {
    localStorage.setItem(LOCK_ON_MINIMIZE_KEY, String(enabled));
    set({ lockOnMinimize: enabled });
  },

  pushToast: (message) => {
    const id = ++toastSeq;
    set((s) => ({ toasts: [...s.toasts, { id, message }] }));
    setTimeout(() => get().dismissToast(id), 2600);
  },

  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
