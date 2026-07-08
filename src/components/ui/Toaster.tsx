import { Info } from "lucide-react";
import { useAppStore } from "../../store/useAppStore";

/** Bottom-centre transient notifications. Rendered once at the app root. */
export function Toaster() {
  const toasts = useAppStore((s) => s.toasts);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex flex-col items-center gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className="animate-fade-rise pointer-events-auto flex items-center gap-2 rounded-lg border border-border bg-surface px-3.5 py-2 text-sm shadow-lg"
        >
          <Info size={15} className="text-primary" />
          {t.message}
        </div>
      ))}
    </div>
  );
}
