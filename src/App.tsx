import { useEffect } from "react";
import { useAppStore } from "./store/useAppStore";
import { VaultSetup } from "./components/VaultSetup";
import { LockScreen } from "./components/LockScreen";
import { AppShell } from "./components/AppShell";
import { LocationUnavailableScreen } from "./components/LocationUnavailableScreen";

function App() {
  const vaultStatus = useAppStore((s) => s.vaultStatus);
  const checkVault = useAppStore((s) => s.checkVault);

  useEffect(() => {
    checkVault();
  }, [checkVault]);

  if (vaultStatus === "checking") {
    return (
      <div className="flex h-full w-full items-center justify-center bg-bg text-sm text-muted">
        Loading vault…
      </div>
    );
  }
  if (vaultStatus === "error") {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-bg px-6 text-center text-sm text-muted">
        <p className="font-medium text-text">Couldn't read your vault.</p>
        <p>The vault file may be corrupted or inaccessible. Check the file and restart the app.</p>
      </div>
    );
  }
  if (vaultStatus === "location-unavailable") return <LocationUnavailableScreen />;
  if (vaultStatus === "no-vault") return <VaultSetup />;
  if (vaultStatus === "locked") return <LockScreen />;
  return <AppShell />;
}

export default App;
