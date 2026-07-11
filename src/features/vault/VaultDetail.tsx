import { useState } from "react";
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
import { Avatar } from "../../components/ui/Avatar";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { useAppStore } from "../../store/useAppStore";
import { vaultService } from "../../services/vault";
import { formatDate } from "../../utils/time";
import type { ItemDetail } from "../../types";

const COPY_HINT = "Copy is preview-only until secure clipboard handling lands.";

interface VaultDetailProps {
  item: ItemDetail;
  onEdit: () => void;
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
  const [revealedPassword, setRevealedPassword] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const copy = () => pushToast(COPY_HINT);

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

  return (
    <div key={item.id} className="animate-fade-rise mx-auto max-w-2xl px-8 py-6">
      <div className="flex items-start gap-4">
        <Avatar name={item.title} size="lg" />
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
        <Button variant="ghost" size="sm" icon={<Pencil size={14} />} onClick={onEdit}>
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
                <CardAction icon={Copy} label="Copy URL" onClick={copy} />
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
            actions={<CardAction icon={Copy} label="Copy username" onClick={copy} />}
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
                <CardAction icon={Copy} label="Copy email" onClick={copy} />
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
              <CardAction icon={History} label="Password history" disabled />
              <CardAction icon={Copy} label="Copy password" onClick={copy} />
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
            actions={<CardAction icon={Copy} label="Copy notes" onClick={copy} />}
          >
            {item.notes}
          </InformationCard>
        )}
      </div>

      <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
        <ReservedBlock
          icon={QrCode}
          title="One-time code (TOTP)"
          body="Add an authenticator secret to show rotating 2FA codes here."
        />
        <ReservedBlock
          icon={History}
          title="Password history"
          body="Previous passwords will be listed here once you change this one."
        />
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
