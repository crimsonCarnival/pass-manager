import { useEffect } from "react";
import { useAppStore } from "./store/useAppStore";
import { VaultSetup } from "./components/VaultSetup";
import { LockScreen } from "./components/LockScreen";
import { AppShell } from "./components/AppShell";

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
  if (vaultStatus === "no-vault") return <VaultSetup />;
  if (vaultStatus === "locked") return <LockScreen />;
  return <AppShell />;
}

export default App;
