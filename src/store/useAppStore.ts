import { create } from "zustand";
import type { AccentColor, FontSize, Section, Theme } from "../types";
import { vaultService, isVaultError } from "../services/vault";

const THEME_KEY = "mypsswds.theme";
const ACCENT_KEY = "mypsswds.accentColor";
const FONT_SIZE_KEY = "mypsswds.fontSize";
const HIGH_CONTRAST_KEY = "mypsswds.highContrast";
const CLIPBOARD_CLEAR_KEY = "mypsswds.clipboardClearSeconds";
const BREACH_CHECK_KEY = "mypsswds.breachCheckEnabled";
const SHOW_FAVICONS_KEY = "mypsswds.showFaviconsEnabled";
const AUTO_LOCK_KEY = "mypsswds.autoLockMinutes";
const LOCK_ON_MINIMIZE_KEY = "mypsswds.lockOnMinimize";
const BACKUP_FREQUENCY_KEY = "mypsswds.backupFrequencyDays";
const BACKUP_KEEP_VERSIONS_KEY = "mypsswds.backupKeepVersions";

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

export function applyAccent(accent: AccentColor): void {
  if (accent === "indigo") {
    delete document.documentElement.dataset.accent;
  } else {
    document.documentElement.dataset.accent = accent;
  }
}

export function applyFontSize(size: FontSize): void {
  if (size === "default") {
    delete document.documentElement.dataset.fontSize;
  } else {
    document.documentElement.dataset.fontSize = size;
  }
}

export function applyHighContrast(enabled: boolean): void {
  if (enabled) {
    document.documentElement.dataset.contrast = "high";
  } else {
    delete document.documentElement.dataset.contrast;
  }
}

function readInitialAccent(): AccentColor {
  const saved = localStorage.getItem(ACCENT_KEY);
  const valid: AccentColor[] = ["indigo", "blue", "green", "purple", "rose", "amber"];
  return valid.includes(saved as AccentColor) ? (saved as AccentColor) : "indigo";
}

function readInitialFontSize(): FontSize {
  const saved = localStorage.getItem(FONT_SIZE_KEY);
  return saved === "small" || saved === "large" ? saved : "default";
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

function readInitialBackupFrequencyDays(): number | null {
  const saved = localStorage.getItem(BACKUP_FREQUENCY_KEY);
  if (saved === "off") return null;
  const n = Number(saved);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

function readInitialBackupKeepVersions(): number | null {
  const saved = localStorage.getItem(BACKUP_KEEP_VERSIONS_KEY);
  if (saved === "unlimited") return null;
  const n = Number(saved);
  return Number.isFinite(n) && n > 0 ? n : 10;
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
  accentColor: AccentColor;
  fontSize: FontSize;
  highContrast: boolean;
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
  /** Days between opportunistic auto-backups (checked on unlock); null = off. */
  backupFrequencyDays: number | null;
  /** Backups to retain after rotation; null = unlimited. */
  backupKeepVersions: number | null;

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
  setAccentColor: (accent: AccentColor) => void;
  setFontSize: (size: FontSize) => void;
  setHighContrast: (enabled: boolean) => void;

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

  // --- backups ---
  setBackupFrequencyDays: (days: number | null) => void;
  setBackupKeepVersions: (versions: number | null) => void;
  maybeAutoBackup: () => Promise<void>;
  restoreBackup: (filename: string) => Promise<void>;

  // --- toasts ---
  pushToast: (message: string) => void;
  dismissToast: (id: number) => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  vaultStatus: "checking",
  activeSection: "vault",
  selectedItemId: null,
  theme: readInitialTheme(),
  accentColor: readInitialAccent(),
  fontSize: readInitialFontSize(),
  highContrast: localStorage.getItem(HIGH_CONTRAST_KEY) === "true",
  toasts: [],
  clipboardClearSeconds: readInitialClipboardClear(),
  breachCheckEnabled: localStorage.getItem(BREACH_CHECK_KEY) === "true",
  showFaviconsEnabled: localStorage.getItem(SHOW_FAVICONS_KEY) === "true",
  autoLockMinutes: readInitialAutoLockMinutes(),
  lockOnMinimize: localStorage.getItem(LOCK_ON_MINIMIZE_KEY) === "true",
  vaultUsingFallbackLocation: false,
  unavailableLocationPath: null,
  backupFrequencyDays: readInitialBackupFrequencyDays(),
  backupKeepVersions: readInitialBackupKeepVersions(),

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
    void get().maybeAutoBackup();
  },

  unlock: async (masterPassword) => {
    await vaultService.unlock(masterPassword);
    set({ vaultStatus: "unlocked" });
    void get().maybeAutoBackup();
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

  setAccentColor: (accent) => {
    localStorage.setItem(ACCENT_KEY, accent);
    applyAccent(accent);
    set({ accentColor: accent });
  },

  setFontSize: (size) => {
    localStorage.setItem(FONT_SIZE_KEY, size);
    applyFontSize(size);
    set({ fontSize: size });
  },

  setHighContrast: (enabled) => {
    localStorage.setItem(HIGH_CONTRAST_KEY, String(enabled));
    applyHighContrast(enabled);
    set({ highContrast: enabled });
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

  setBackupFrequencyDays: (days) => {
    localStorage.setItem(BACKUP_FREQUENCY_KEY, days === null ? "off" : String(days));
    set({ backupFrequencyDays: days });
  },

  setBackupKeepVersions: (versions) => {
    localStorage.setItem(BACKUP_KEEP_VERSIONS_KEY, versions === null ? "unlimited" : String(versions));
    set({ backupKeepVersions: versions });
  },

  maybeAutoBackup: async () => {
    const frequencyDays = get().backupFrequencyDays;
    if (frequencyDays === null) return;
    try {
      const backups = await vaultService.listBackups();
      const newest = backups[0];
      const dueSince = newest ? Date.now() - new Date(newest.createdAt).getTime() : Infinity;
      if (dueSince >= frequencyDays * 24 * 60 * 60 * 1000) {
        await vaultService.createBackup(get().backupKeepVersions);
        get().pushToast("Automatic backup created.");
      }
    } catch {
      // Opportunistic — never blocks unlock on failure.
    }
  },

  restoreBackup: async (filename) => {
    const probe = await vaultService.restoreBackup(filename);
    set({
      vaultStatus: probe.exists ? "locked" : "no-vault",
      selectedItemId: null,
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
