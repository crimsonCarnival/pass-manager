interface ToggleProps {
  label: string;
  checked: boolean;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
  /** Hide the visible text (label still used as the accessible name). */
  hideLabel?: boolean;
}

/** Labelled switch. Interactive (holds its own visual state) but drives no logic. */
export function Toggle({ label, checked, onChange, disabled, hideLabel }: ToggleProps) {
  if (hideLabel) {
    return (
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange?.(!checked)}
        className={[
          "relative h-5 w-9 shrink-0 rounded-full transition",
          checked ? "bg-primary" : "bg-border",
          disabled ? "opacity-50" : "",
        ].join(" ")}
      >
        <span
          className={[
            "absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all",
            checked ? "left-4" : "left-0.5",
          ].join(" ")}
        />
      </button>
    );
  }

  return (
    <label
      className={`flex items-center justify-between gap-3 py-2 text-sm ${
        disabled ? "opacity-50" : "cursor-pointer"
      }`}
    >
      <span>{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange?.(!checked)}
        className={[
          "relative h-5 w-9 shrink-0 rounded-full transition",
          checked ? "bg-primary" : "bg-border",
        ].join(" ")}
      >
        <span
          className={[
            "absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all",
            checked ? "left-4" : "left-0.5",
          ].join(" ")}
        />
      </button>
    </label>
  );
}
