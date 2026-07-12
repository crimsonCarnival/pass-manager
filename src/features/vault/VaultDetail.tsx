import { useEffect, useState } from "react";
import {
  Globe,
  User,
  Mail,
  KeyRound,
  Eye,
  EyeOff,
  Copy,
  ExternalLink,
  Send,
  RefreshCw,
  History,
  Star,
  Pencil,
  CopyPlus,
  FolderInput,
  Trash2,
  Tag,
  Clock,
  Paperclip,
  QrCode,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  InformationCard,
  CardAction,
} from "../../components/ui/InformationCard";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Favicon } from "../../components/ui/Favicon";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { PasswordHistoryModal } from "./PasswordHistoryModal";
import { TotpCard } from "./TotpCard";
import { useAppStore } from "../../store/useAppStore";
import { vaultService } from "../../services/vault";
import { formatDate } from "../../utils/time";
import type { ItemDetail, PasswordHistoryEntry } from "../../types";

interface VaultDetailProps {
  item: ItemDetail;
  onEdit: (focusTotp?: boolean) => void;
  onDelete: () => void;
  onToggleFavorite: () => void;
}

export function VaultDetail({
  item,
  onEdit,
  onDelete,
  onToggleFavorite,
}: VaultDetailProps) {
  const pushToast = useAppStore((s) => s.pushToast);
  const copyToClipboard = useAppStore((s) => s.copyToClipboard);
  const [revealedPassword, setRevealedPassword] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [history, setHistory] = useState<PasswordHistoryEntry[]>([]);
  const [revealedHistory, setRevealedHistory] = useState<Record<string, string>>({});
  const [historyOpen, setHistoryOpen] = useState(false);

  useEffect(() => {
    setRevealedPassword(null);
    setRevealedHistory({});
    vaultService
      .listPasswordHistory(item.id)
      .then(setHistory)
      .catch(() => setHistory([]));
  }, [item.id, item.modifiedAt]);

  async function copyPlain(label: string, value: string) {
    await copyToClipboard(value);
    pushToast(`${label} copied to clipboard.`);
  }

  async function handleToggleReveal() {
    if (revealedPassword !== null) {
      setRevealedPassword(null);
      return;
    }
    setRevealing(true);
    try {
      const pw = await vaultService.revealPassword(item.id);
      setRevealedPassword(pw);
    } catch {
      pushToast("Couldn't reveal password.");
    } finally {
      setRevealing(false);
    }
  }

  async function copyPassword() {
    const pw = revealedPassword ?? (await vaultService.revealPassword(item.id).catch(() => null));
    if (!pw) {
      pushToast("Couldn't reveal password.");
      return;
    }
    await copyPlain("Password", pw);
  }

  async function handleToggleHistoryReveal(entry: PasswordHistoryEntry) {
    if (revealedHistory[entry.id] !== undefined) {
      setRevealedHistory((h) => {
        const next = { ...h };
        delete next[entry.id];
        return next;
      });
      return;
    }
    try {
      const pw = await vaultService.revealHistoryPassword(entry.id);
      setRevealedHistory((h) => ({ ...h, [entry.id]: pw }));
    } catch {
      pushToast("Couldn't reveal that password.");
    }
  }

  async function copyHistoryPassword(entry: PasswordHistoryEntry) {
    const pw = revealedHistory[entry.id] ?? (await vaultService.revealHistoryPassword(entry.id).catch(() => null));
    if (!pw) {
      pushToast("Couldn't reveal that password.");
      return;
    }
    await copyPlain("Password", pw);
  }

  return (
    <div key={item.id} className="animate-fade-rise mx-auto max-w-2xl px-8 py-6">
      <div className="flex items-start gap-4">
        <Favicon name={item.title} website={item.website} size="lg" />
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight">{item.title}</h1>
            {item.favorite && (
              <Star size={16} className="fill-warning text-warning" />
            )}
          </div>
          <span className="text-sm text-muted">{item.category}</span>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-1">
        <Button variant="ghost" size="sm" icon={<Pencil size={14} />} onClick={() => onEdit()}>
          Edit
        </Button>
        <Button variant="ghost" size="sm" icon={<CopyPlus size={14} />} disabled>
          Duplicate
        </Button>
        <Button
          variant="ghost"
          size="sm"
          icon={<Star size={14} />}
          onClick={onToggleFavorite}
        >
          {item.favorite ? "Unfavorite" : "Favorite"}
        </Button>
        <Button variant="ghost" size="sm" icon={<FolderInput size={14} />} disabled>
          Move
        </Button>
        <Button
          variant="danger"
          size="sm"
          icon={<Trash2 size={14} />}
          onClick={() => setConfirmingDelete(true)}
        >
          Delete
        </Button>
      </div>

      <div className="mt-5 space-y-2.5">
        {item.website && (
          <InformationCard
            icon={Globe}
            label="Website"
            actions={
              <>
                <CardAction icon={ExternalLink} label="Open website" disabled />
                <CardAction icon={Copy} label="Copy URL" onClick={() => void copyPlain("URL", item.website!)} />
              </>
            }
          >
            {item.website}
          </InformationCard>
        )}

        {item.username && (
          <InformationCard
            icon={User}
            label="Username"
            actions={<CardAction icon={Copy} label="Copy username" onClick={() => void copyPlain("Username", item.username!)} />}
          >
            {item.username}
          </InformationCard>
        )}

        {item.email && (
          <InformationCard
            icon={Mail}
            label="Email"
            actions={
              <>
                <CardAction icon={Send} label="Send email" disabled />
                <CardAction icon={Copy} label="Copy email" onClick={() => void copyPlain("Email", item.email!)} />
              </>
            }
          >
            {item.email}
          </InformationCard>
        )}

        <InformationCard
          icon={KeyRound}
          label="Password"
          mono
          actions={
            <>
              <CardAction
                icon={revealedPassword !== null ? EyeOff : Eye}
                label={revealedPassword !== null ? "Hide password" : "Reveal password"}
                onClick={handleToggleReveal}
                disabled={revealing}
              />
              <CardAction icon={RefreshCw} label="Generate new password" disabled />
              <CardAction icon={Copy} label="Copy password" onClick={() => void copyPassword()} />
            </>
          }
        >
          <span className="transition-all">
            {revealedPassword !== null ? revealedPassword : "•".repeat(16)}
          </span>
        </InformationCard>

        {item.notes && (
          <InformationCard
            icon={Tag}
            label="Notes"
            actions={<CardAction icon={Copy} label="Copy notes" onClick={() => void copyPlain("Notes", item.notes!)} />}
          >
            {item.notes}
          </InformationCard>
        )}
      </div>

      <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
        {item.hasTotp ? (
          <TotpCard itemId={item.id} />
        ) : (
          <button
            type="button"
            onClick={() => onEdit(true)}
            className="rounded-xl border border-dashed border-border bg-surface/40 p-3.5 text-left transition hover:border-border/80"
          >
            <div className="flex items-center gap-2 text-sm font-medium text-muted">
              <QrCode size={15} />
              One-time code (TOTP)
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Add an authenticator secret to show rotating 2FA codes here.
            </p>
          </button>
        )}
        {history.length === 0 ? (
          <ReservedBlock
            icon={History}
            title="Password history"
            body="Previous passwords will be listed here once you change this one."
          />
        ) : (
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="rounded-xl border border-border bg-surface p-3.5 text-left transition hover:border-border/80"
          >
            <div className="flex items-center gap-2 text-sm font-medium">
              <History size={15} className="text-muted" />
              Password history
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              {history.length} previous password{history.length === 1 ? "" : "s"} — view
            </p>
          </button>
        )}
        <ReservedBlock
          icon={Paperclip}
          title="Attachments"
          body="Encrypted files — recovery keys, licences — attach to this entry."
        />
        <ReservedBlock
          icon={Tag}
          title="Custom fields"
          body="Add typed fields: PIN, security question, API key, and more."
        />
      </div>

      {item.tags.length > 0 && (
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Tag size={14} className="text-muted" />
          {item.tags.map((t) => (
            <Badge key={t} tone="neutral">
              {t}
            </Badge>
          ))}
        </div>
      )}

      <div className="mt-6 flex items-center gap-2 border-t border-border pt-4 text-xs text-muted">
        <Clock size={13} />
        <span>Created {formatDate(item.createdAt)}</span>
        <span>·</span>
        <span>Modified {formatDate(item.modifiedAt)}</span>
      </div>

      {confirmingDelete && (
        <ConfirmDialog
          title="Delete this entry?"
          body={`"${item.title}" will be permanently deleted. This can't be undone.`}
          confirmLabel="Delete"
          danger
          onConfirm={() => {
            setConfirmingDelete(false);
            onDelete();
          }}
          onCancel={() => setConfirmingDelete(false)}
        />
      )}

      {historyOpen && (
        <PasswordHistoryModal
          entries={history}
          revealed={revealedHistory}
          onToggleReveal={(entry) => void handleToggleHistoryReveal(entry)}
          onCopy={(entry) => void copyHistoryPassword(entry)}
          onClose={() => setHistoryOpen(false)}
        />
      )}
    </div>
  );
}

function ReservedBlock({
  icon: Icon,
  title,
  body,
}: {
  icon: LucideIcon;
  title: string;
  body: string;
}) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-surface/40 p-3.5">
      <div className="flex items-center gap-2 text-sm font-medium text-muted">
        <Icon size={15} />
        {title}
      </div>
      <p className="mt-1 text-xs leading-relaxed text-muted">{body}</p>
    </div>
  );
}
