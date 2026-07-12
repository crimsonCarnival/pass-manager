import { TriangleAlert } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { useAutoLock } from "../hooks/useAutoLock";
import { Sidebar } from "./Sidebar";
import { Toaster } from "./ui/Toaster";
import { VaultView } from "../features/vault/VaultView";
import { GeneratorView } from "../features/generator/GeneratorView";
import { HealthView } from "../features/dashboard/HealthView";
import { SettingsView } from "../features/settings/SettingsView";

export function AppShell() {
  const activeSection = useAppStore((s) => s.activeSection);
  const vaultUsingFallbackLocation = useAppStore((s) => s.vaultUsingFallbackLocation);
  const setSection = useAppStore((s) => s.setSection);
  useAutoLock();

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-bg">
      {vaultUsingFallbackLocation && (
        <button
          onClick={() => setSection("settings")}
          className="flex shrink-0 items-center justify-center gap-2 bg-warning/10 px-4 py-1.5 text-xs font-medium text-warning transition hover:bg-warning/15"
        >
          <TriangleAlert size={13} />
          Using the default vault — your custom location isn't reachable. Fix in Settings.
        </button>
      )}
      <div className="flex flex-1 overflow-hidden">
        <Sidebar />
        <main className="flex-1 overflow-hidden">
          {activeSection === "vault" && <VaultView />}
          {activeSection === "generator" && <GeneratorView />}
          {activeSection === "health" && <HealthView />}
          {activeSection === "settings" && <SettingsView />}
        </main>
        <Toaster />
      </div>
    </div>
  );
}
