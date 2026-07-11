import { useEffect, useState } from "react";

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange?: (value: number) => void;
  disabled?: boolean;
}

/** Labelled range input with a clickable, editable value readout. */
export function Slider({
  label,
  value,
  min,
  max,
  onChange,
  disabled,
}: SliderProps) {
  const [text, setText] = useState(String(value));

  useEffect(() => {
    setText(String(value));
  }, [value]);

  function commit() {
    const n = Number(text);
    if (Number.isFinite(n)) {
      onChange?.(Math.min(max, Math.max(min, Math.round(n))));
    } else {
      setText(String(value));
    }
  }

  return (
    <div className={disabled ? "opacity-50" : ""}>
      <div className="mb-2 flex items-center justify-between text-sm">
        <span>{label}</span>
        <input
          type="number"
          min={min}
          max={max}
          value={text}
          disabled={disabled}
          aria-label={`${label} value`}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className="w-14 rounded-md border border-border bg-surface-2 px-1.5 py-0.5 text-right font-mono text-muted outline-none focus:border-primary focus:text-text"
        />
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
