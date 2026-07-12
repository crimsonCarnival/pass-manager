import { useState } from "react";
import { FolderSearch, FolderOpen } from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { useAppStore } from "../store/useAppStore";

export function LocationUnavailableScreen() {
  const unavailableLocationPath = useAppStore((s) => s.unavailableLocationPath);
  const pointVaultLocation = useAppStore((s) => s.pointVaultLocation);
  const recheckVaultLocation = useAppStore((s) => s.recheckVaultLocation);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function chooseFolder() {
    const dir = await open({ directory: true, multiple: false, title: "Choose vault folder" });
    if (!dir || Array.isArray(dir)) return;
    setBusy(true);
    setError(null);
    try {
      await pointVaultLocation(dir);
    } catch {
      setError("Couldn't use that folder.");
    } finally {
      setBusy(false);
    }
  }

  async function useDefault() {
    setBusy(true);
    setError(null);
    try {
      await recheckVaultLocation();
    } catch {
      setError("Default vault isn't available either.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full w-full items-center justify-center bg-bg px-4">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-8 text-center shadow-xl">
        <div className="mb-4 flex justify-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-warning/10 text-warning">
            <FolderSearch size={28} />
          </div>
        </div>
        <h1 className="text-lg font-semibold">Vault not found</h1>
        <p className="mt-2 text-sm text-muted">
          The vault at{" "}
          <code className="rounded bg-surface-2 px-1 py-0.5 text-xs">
            {unavailableLocationPath ?? "the configured location"}
          </code>{" "}
          isn't reachable — the drive may be unplugged, or the folder moved.
        </p>

        {error && <p className="mt-3 text-xs text-danger">{error}</p>}

        <button
          onClick={() => void chooseFolder()}
          disabled={busy}
          className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-primary py-2.5 text-sm font-medium text-primary-fg transition hover:opacity-90 active:opacity-80 disabled:opacity-50"
        >
          <FolderOpen size={15} />
          Choose a folder
        </button>
        <button
          onClick={() => void useDefault()}
          disabled={busy}
          className="mt-2 w-full rounded-lg py-2 text-xs text-muted transition hover:text-text disabled:opacity-50"
        >
          Retry
        </button>
      </div>
    </div>
  );
}
