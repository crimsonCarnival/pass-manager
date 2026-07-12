import { TriangleAlert } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { useAutoLock } from "../hooks/useAutoLock";
import { Sidebar } from "./Sidebar";
import { MobileTabBar } from "./MobileTabBar";
import { isMobilePlatform } from "../utils/platform";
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

  const mobile = isMobilePlatform();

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
        {!mobile && <Sidebar />}
        <main className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-hidden">
            {activeSection === "vault" && <VaultView />}
            {activeSection === "generator" && <GeneratorView />}
            {activeSection === "health" && <HealthView />}
            {activeSection === "settings" && <SettingsView />}
          </div>
          {mobile && <MobileTabBar />}
        </main>
        <Toaster />
      </div>
    </div>
  );
}
