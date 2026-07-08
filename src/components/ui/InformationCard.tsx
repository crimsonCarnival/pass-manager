import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

interface InformationCardProps {
  icon: LucideIcon;
  label: string;
  /** Rendered value — string, masked dots, or custom node (e.g. mono password). */
  children: ReactNode;
  /** Contextual actions, revealed on hover/focus. Usually icon buttons. */
  actions?: ReactNode;
  mono?: boolean;
}

/**
 * The core field primitive used across the vault details panel and elsewhere.
 * A labelled row with an icon, a value, and a slot for contextual actions that
 * fade in on hover/focus — the same component will back Website, Username,
 * Password, Notes, TOTP, custom fields, etc.
 */
export function InformationCard({
  icon: Icon,
  label,
  children,
  actions,
  mono,
}: InformationCardProps) {
  return (
    <div className="group flex items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3 transition hover:border-border/80">
      <Icon size={17} className="shrink-0 text-muted" />
      <div className="min-w-0 flex-1">
        <div className="text-[11px] uppercase tracking-wide text-muted">
          {label}
        </div>
        <div
          className={`truncate text-sm ${mono ? "font-mono" : ""}`}
          data-selectable
        >
          {children}
        </div>
      </div>
      {actions && (
        <div className="flex items-center gap-0.5 opacity-0 transition group-focus-within:opacity-100 group-hover:opacity-100">
          {actions}
        </div>
      )}
    </div>
  );
}

/** Small square icon button for card actions. Disabled = future capability. */
export function CardAction({
  icon: Icon,
  label,
  onClick,
  disabled,
}: {
  icon: LucideIcon;
  label: string;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={disabled ? `${label} — available in a future update` : label}
      className="rounded-md p-1.5 text-muted transition hover:bg-surface-2 hover:text-text disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
    >
      <Icon size={16} />
    </button>
  );
}
