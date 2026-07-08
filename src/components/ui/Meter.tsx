type MeterTone = "danger" | "warning" | "success" | "primary";

const TONE_BG: Record<MeterTone, string> = {
  danger: "bg-danger",
  warning: "bg-warning",
  success: "bg-success",
  primary: "bg-primary",
};

interface MeterProps {
  /** 0–100 fill. */
  value: number;
  tone?: MeterTone;
  label?: string;
  /** Right-aligned readout, e.g. "Strong" or "94 bits". */
  caption?: string;
}

/** Horizontal progress bar for strength, entropy, and score readouts. */
export function Meter({ value, tone = "primary", label, caption }: MeterProps) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div>
      {(label || caption) && (
        <div className="mb-1.5 flex items-center justify-between text-xs">
          {label && <span className="text-muted">{label}</span>}
          {caption && <span className="font-medium">{caption}</span>}
        </div>
      )}
      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2"
        role="progressbar"
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
      >
        <div
          className={`h-full rounded-full transition-all ${TONE_BG[tone]}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}
