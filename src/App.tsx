import { useAppStore } from "./store/useAppStore";
import { LockScreen } from "./components/LockScreen";
import { AppShell } from "./components/AppShell";

/**
 * Top-level gate: the vault is either locked (master-password screen) or
 * unlocked (the full app shell). This mirrors the real security model where
 * nothing in the vault is reachable until the KDF-derived key exists.
 */
function App() {
  const locked = useAppStore((s) => s.locked);
  return locked ? <LockScreen /> : <AppShell />;
}

export default App;
