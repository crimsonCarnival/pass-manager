import { create } from "zustand";
import type { Section, Theme } from "../types";
import { vaultService, isVaultError } from "../services/vault";

const THEME_KEY = "mypsswds.theme";
const CLIPBOARD_CLEAR_KEY = "mypsswds.clipboardClearSeconds";
const BREACH_CHECK_KEY = "mypsswds.breachCheckEnabled";
const SHOW_FAVICONS_KEY = "mypsswds.showFaviconsEnabled";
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

export type VaultStatus =
  | "checking"
  | "no-vault"
  | "locked"
  | "unlocked"
  | "location-unavailable"
  | "error";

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
  /** Opt-in favicon fetching (Google s2favicons) — default off, sends site domains to Google. */
  showFaviconsEnabled: boolean;
  /** Minutes of inactivity before auto-lock; null = never. */
  autoLockMinutes: number | null;
  lockOnMinimize: boolean;
  /** True once a vault is confirmed reachable but its custom location wasn't — using the default instead. */
  vaultUsingFallbackLocation: boolean;
  /** The unreachable custom path, set only when vaultStatus is "location-unavailable". */
  unavailableLocationPath: string | null;

  // --- vault lifecycle ---
  checkVault: () => Promise<void>;
  createVault: (masterPassword: string) => Promise<void>;
  unlock: (masterPassword: string) => Promise<void>;
  lock: () => Promise<void>;
  recheckVaultLocation: () => Promise<void>;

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
  setShowFaviconsEnabled: (enabled: boolean) => void;

  // --- auto-lock ---
  setAutoLockMinutes: (minutes: number | null) => void;
  setLockOnMinimize: (enabled: boolean) => void;

  // --- portable location ---
  relocateVaultLocation: (newDir: string) => Promise<void>;
  pointVaultLocation: (newDir: string) => Promise<void>;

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
  showFaviconsEnabled: localStorage.getItem(SHOW_FAVICONS_KEY) === "true",
  autoLockMinutes: readInitialAutoLockMinutes(),
  lockOnMinimize: localStorage.getItem(LOCK_ON_MINIMIZE_KEY) === "true",
  vaultUsingFallbackLocation: false,
  unavailableLocationPath: null,

  checkVault: async () => {
    try {
      const probe = await vaultService.exists();
      set({
        vaultStatus: probe.exists ? "locked" : "no-vault",
        vaultUsingFallbackLocation: probe.usingFallback,
      });
    } catch (e) {
      if (isVaultError(e) && e.kind === "LocationUnavailable") {
        set({ vaultStatus: "location-unavailable", unavailableLocationPath: e.message ?? null });
        return;
      }
      set({ vaultStatus: "error" });
    }
  },

  recheckVaultLocation: async () => {
    await get().checkVault();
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

  setShowFaviconsEnabled: (enabled) => {
    localStorage.setItem(SHOW_FAVICONS_KEY, String(enabled));
    set({ showFaviconsEnabled: enabled });
  },

  setAutoLockMinutes: (minutes) => {
    localStorage.setItem(AUTO_LOCK_KEY, minutes === null ? "off" : String(minutes));
    set({ autoLockMinutes: minutes });
  },

  setLockOnMinimize: (enabled) => {
    localStorage.setItem(LOCK_ON_MINIMIZE_KEY, String(enabled));
    set({ lockOnMinimize: enabled });
  },

  relocateVaultLocation: async (newDir) => {
    const probe = await vaultService.relocateVault(newDir);
    set({
      vaultStatus: probe.exists ? "locked" : "no-vault",
      vaultUsingFallbackLocation: probe.usingFallback,
      unavailableLocationPath: null,
      selectedItemId: null,
    });
  },

  pointVaultLocation: async (newDir) => {
    const probe = await vaultService.pointVaultLocation(newDir);
    set({
      vaultStatus: probe.exists ? "locked" : "no-vault",
      vaultUsingFallbackLocation: probe.usingFallback,
      unavailableLocationPath: null,
    });
  },

  pushToast: (message) => {
    const id = ++toastSeq;
    set((s) => ({ toasts: [...s.toasts, { id, message }] }));
    setTimeout(() => get().dismissToast(id), 2600);
  },

  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
