import { KeyRound, Wand2, Activity, Settings } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import type { Section } from "../types";

const NAV: { id: Section; label: string; icon: LucideIcon }[] = [
  { id: "vault", label: "Vault", icon: KeyRound },
  { id: "generator", label: "Generator", icon: Wand2 },
  { id: "health", label: "Health", icon: Activity },
  { id: "settings", label: "Settings", icon: Settings },
];

export function MobileTabBar() {
  const activeSection = useAppStore((s) => s.activeSection);
  const setSection = useAppStore((s) => s.setSection);

  return (
    <nav className="flex shrink-0 items-stretch border-t border-border bg-surface">
      {NAV.map(({ id, label, icon: Icon }) => {
        const active = id === activeSection;
        return (
          <button
            key={id}
            onClick={() => setSection(id)}
            className={[
              "flex flex-1 flex-col items-center gap-1 py-2 text-[11px] transition",
              active ? "text-primary" : "text-muted",
            ].join(" ")}
          >
            <Icon size={20} />
            {label}
          </button>
        );
      })}
    </nav>
  );
}
