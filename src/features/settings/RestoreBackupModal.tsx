import { useState } from "react";
import { DatabaseBackup, X, RotateCcw } from "lucide-react";
import { CardAction } from "../../components/ui/InformationCard";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { formatDate } from "../../utils/time";
import type { BackupEntry } from "../../types";

interface RestoreBackupModalProps {
  entries: BackupEntry[];
  onRestore: (filename: string) => void;
  onClose: () => void;
}

export function RestoreBackupModal({ entries, onRestore, onClose }: RestoreBackupModalProps) {
  const [confirming, setConfirming] = useState<BackupEntry | null>(null);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-overlay)] px-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="restore-backup-title"
      onClick={onClose}
    >
      <div
        className="max-h-[70vh] w-full max-w-md overflow-y-auto rounded-2xl border border-border bg-surface p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 id="restore-backup-title" className="flex items-center gap-2 text-base font-semibold">
            <DatabaseBackup size={17} className="text-muted" />
            Restore a backup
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

        {entries.length === 0 ? (
          <p className="text-sm text-muted">No backups yet.</p>
        ) : (
          <div className="space-y-1.5">
            {entries.map((entry) => (
              <div
                key={entry.filename}
                className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm"
              >
                <span className="flex-1">{formatDate(entry.createdAt)}</span>
                <CardAction icon={RotateCcw} label="Restore" onClick={() => setConfirming(entry)} />
              </div>
            ))}
          </div>
        )}
      </div>

      {confirming && (
        <ConfirmDialog
          title="Restore this backup?"
          body={`This overwrites your current vault with the backup from ${formatDate(confirming.createdAt)}. A safety backup of the current state is taken first, so this is recoverable — but you'll need the master password that was active at the time of this backup.`}
          confirmLabel="Restore"
          danger
          onConfirm={() => {
            const filename = confirming.filename;
            setConfirming(null);
            onRestore(filename);
          }}
          onCancel={() => setConfirming(null)}
        />
      )}
    </div>
  );
}
