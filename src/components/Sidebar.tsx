import {
  ShieldCheck,
  KeyRound,
  Wand2,
  Activity,
  Settings,
  Lock,
  Sun,
  Moon,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import type { Section } from "../types";

const NAV: { id: Section; label: string; icon: LucideIcon }[] = [
  { id: "vault", label: "Vault", icon: KeyRound },
  { id: "generator", label: "Generator", icon: Wand2 },
  { id: "health", label: "Health", icon: Activity },
  { id: "settings", label: "Settings", icon: Settings },
];

export function Sidebar() {
  const activeSection = useAppStore((s) => s.activeSection);
  const setSection = useAppStore((s) => s.setSection);
  const lock = useAppStore((s) => s.lock);
  const theme = useAppStore((s) => s.theme);
  const toggleTheme = useAppStore((s) => s.toggleTheme);

  return (
    <aside className="flex w-56 shrink-0 flex-col border-r border-border bg-surface">
      {/* Brand */}
      <div className="flex items-center gap-2.5 px-5 py-5">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <ShieldCheck size={18} />
        </div>
        <div className="leading-tight">
          <div className="text-sm font-semibold">myPsswds</div>
          <div className="text-[11px] text-muted">Personal vault</div>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 px-3">
        {NAV.map(({ id, label, icon: Icon }) => {
          const active = id === activeSection;
          return (
            <button
              key={id}
              onClick={() => setSection(id)}
              className={[
                "mb-1 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm transition",
                active
                  ? "bg-primary/10 font-medium text-primary"
                  : "text-muted hover:bg-surface-2 hover:text-text",
              ].join(" ")}
            >
              <Icon size={17} />
              {label}
            </button>
          );
        })}
      </nav>

      {/* Footer actions */}
      <div className="flex items-center justify-between gap-2 border-t border-border p-3">
        <button
          onClick={lock}
          className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-surface-2 py-2 text-xs font-medium text-muted transition hover:text-danger"
        >
          <Lock size={14} />
          Lock
        </button>
        <button
          onClick={toggleTheme}
          aria-label="Toggle theme"
          className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface-2 text-muted transition hover:text-text"
        >
          {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
        </button>
      </div>
      <div className="px-4 pb-3 text-center text-[10px] text-muted">
        v0.1.0 · offline
      </div>
    </aside>
  );
}
