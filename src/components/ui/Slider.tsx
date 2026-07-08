interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange?: (value: number) => void;
  disabled?: boolean;
}

/** Labelled range input with a live value readout. */
export function Slider({
  label,
  value,
  min,
  max,
  onChange,
  disabled,
}: SliderProps) {
  return (
    <div className={disabled ? "opacity-50" : ""}>
      <div className="mb-2 flex items-center justify-between text-sm">
        <span>{label}</span>
        <span className="font-mono text-muted">{value}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => onChange?.(Number(e.target.value))}
        className="w-full accent-[var(--color-primary)]"
      />
    </div>
  );
}
