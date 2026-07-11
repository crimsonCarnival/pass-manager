import { useEffect } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useAppStore } from "../store/useAppStore";

const ACTIVITY_EVENTS = ["mousemove", "keydown", "click"] as const;

/** Locks the vault after inactivity and/or on window minimize, per Settings. */
export function useAutoLock(): void {
  const vaultStatus = useAppStore((s) => s.vaultStatus);
  const autoLockMinutes = useAppStore((s) => s.autoLockMinutes);
  const lockOnMinimize = useAppStore((s) => s.lockOnMinimize);

  useEffect(() => {
    if (vaultStatus !== "unlocked" || autoLockMinutes === null) return;

    let timer: ReturnType<typeof setTimeout>;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        void useAppStore.getState().lock();
      }, autoLockMinutes * 60 * 1000);
    };

    reset();
    ACTIVITY_EVENTS.forEach((event) => window.addEventListener(event, reset, { passive: true }));

    return () => {
      clearTimeout(timer);
      ACTIVITY_EVENTS.forEach((event) => window.removeEventListener(event, reset));
    };
  }, [vaultStatus, autoLockMinutes]);

  useEffect(() => {
    if (vaultStatus !== "unlocked" || !lockOnMinimize) return;

    const win = getCurrentWindow();
    const unlistenPromise = win.onResized(async () => {
      if (await win.isMinimized()) {
        void useAppStore.getState().lock();
      }
    });

    return () => {
      void unlistenPromise.then((unlisten) => unlisten());
    };
  }, [vaultStatus, lockOnMinimize]);
}
