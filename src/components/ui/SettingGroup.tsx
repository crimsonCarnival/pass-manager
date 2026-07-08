import type { ReactNode } from "react";

/** Titled card that groups related settings rows. */
export function SettingGroup({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="mb-6">
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">
        {title}
      </h2>
      <div className="divide-y divide-border rounded-xl border border-border bg-surface px-4">
        {children}
      </div>
    </section>
  );
}

/** A single labelled setting row with a control (or read-only value) on the right. */
export function SettingRow({
  label,
  description,
  control,
}: {
  label: string;
  description?: string;
  control: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <div className="min-w-0">
        <div className="text-sm">{label}</div>
        {description && (
          <div className="mt-0.5 text-xs text-muted">{description}</div>
        )}
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  );
}
