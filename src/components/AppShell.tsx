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
  useAutoLock();

  return (
    <div className="flex h-full w-full overflow-hidden bg-bg">
      <Sidebar />
      <main className="flex-1 overflow-hidden">
        {activeSection === "vault" && <VaultView />}
        {activeSection === "generator" && <GeneratorView />}
        {activeSection === "health" && <HealthView />}
        {activeSection === "settings" && <SettingsView />}
      </main>
      <Toaster />
    </div>
  );
}
