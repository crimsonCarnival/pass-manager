import { History, X, Eye, EyeOff, Copy } from "lucide-react";
import { CardAction } from "../../components/ui/InformationCard";
import { formatDate } from "../../utils/time";
import type { PasswordHistoryEntry } from "../../types";

interface PasswordHistoryModalProps {
  entries: PasswordHistoryEntry[];
  revealed: Record<string, string>;
  onToggleReveal: (entry: PasswordHistoryEntry) => void;
  onCopy: (entry: PasswordHistoryEntry) => void;
  onClose: () => void;
}

export function PasswordHistoryModal({
  entries,
  revealed,
  onToggleReveal,
  onCopy,
  onClose,
}: PasswordHistoryModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-overlay)] px-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="password-history-title"
      onClick={onClose}
    >
      <div
        className="max-h-[70vh] w-full max-w-md overflow-y-auto rounded-2xl border border-border bg-surface p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 id="password-history-title" className="flex items-center gap-2 text-base font-semibold">
            <History size={17} className="text-muted" />
            Password history
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-text"
          >
            <X size={16} />
          </button>
        </div>

        <div className="space-y-1.5">
          {entries.map((entry) => (
            <div
              key={entry.id}
              className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs"
            >
              <span className="min-w-0 flex-1 truncate font-mono" data-selectable>
                {revealed[entry.id] ?? "•".repeat(12)}
              </span>
              <span className="shrink-0 text-muted">{formatDate(entry.changedAt)}</span>
              <CardAction
                icon={revealed[entry.id] !== undefined ? EyeOff : Eye}
                label={revealed[entry.id] !== undefined ? "Hide" : "Reveal"}
                onClick={() => onToggleReveal(entry)}
              />
              <CardAction icon={Copy} label="Copy" onClick={() => onCopy(entry)} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
