import { create } from "zustand";
import type { Section, Theme } from "../types";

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

/**
 * UI state store. Deliberately holds NO business/domain logic — no vault data,
 * no crypto. Those belong in services/backend. This tracks only what the shell
 * needs to render: is the vault locked, which section/item is active, and theme.
 */
interface AppState {
  locked: boolean;
  activeSection: Section;
  selectedItemId: string | null;
  theme: Theme;
  toasts: Toast[];

  // --- auth (FAKED in skeleton) ---
  /** Skeleton: accepts any non-empty password. Real KDF/unlock comes later. */
  unlock: (masterPassword: string) => boolean;
  lock: () => void;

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
  locked: true,
  activeSection: "vault",
  selectedItemId: null,
  theme: readInitialTheme(),
  toasts: [],

  unlock: (masterPassword) => {
    // STUB: no real authentication. Any non-empty input unlocks.
    if (masterPassword.trim().length === 0) return false;
    set({ locked: false });
    return true;
  },

  lock: () => set({ locked: true, selectedItemId: null }),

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
