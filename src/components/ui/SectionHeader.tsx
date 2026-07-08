import type { ReactNode } from "react";

interface SectionHeaderProps {
  title: string;
  description?: string;
  /** Optional right-aligned content (actions, status). */
  actions?: ReactNode;
  /** Small uppercase label above the title. */
  eyebrow?: string;
}

/** Standard heading block used at the top of every screen and settings group. */
export function SectionHeader({
  title,
  description,
  actions,
  eyebrow,
}: SectionHeaderProps) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        {eyebrow && (
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
            {eyebrow}
          </div>
        )}
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {description && (
          <p className="mt-1 max-w-prose text-sm text-muted">{description}</p>
        )}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}
