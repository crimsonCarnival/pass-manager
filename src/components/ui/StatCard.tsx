import type { LucideIcon } from "lucide-react";

type StatTone = "neutral" | "success" | "warning" | "danger";

const TONE_TEXT: Record<StatTone, string> = {
  neutral: "text-text",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
};

const TONE_ICON: Record<StatTone, string> = {
  neutral: "bg-surface-2 text-muted",
  success: "bg-success/10 text-success",
  warning: "bg-warning/10 text-warning",
  danger: "bg-danger/10 text-danger",
};

interface StatCardProps {
  icon: LucideIcon;
  label: string;
  value: string | number;
  hint?: string;
  tone?: StatTone;
}

/** A single metric tile for dashboards (health, vault statistics). */
export function StatCard({
  icon: Icon,
  label,
  value,
  hint,
  tone = "neutral",
}: StatCardProps) {
  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted">{label}</span>
        <span
          className={`flex h-7 w-7 items-center justify-center rounded-lg ${TONE_ICON[tone]}`}
        >
          <Icon size={15} />
        </span>
      </div>
      <div className={`mt-3 text-2xl font-semibold tracking-tight ${TONE_TEXT[tone]}`}>
        {value}
      </div>
      {hint && <div className="mt-0.5 text-xs text-muted">{hint}</div>}
    </div>
  );
}
