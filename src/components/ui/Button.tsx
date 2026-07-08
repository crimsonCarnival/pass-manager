import type { ButtonHTMLAttributes, ReactNode } from "react";

type Variant = "primary" | "subtle" | "ghost" | "danger";
type Size = "sm" | "md";

const VARIANTS: Record<Variant, string> = {
  primary:
    "bg-primary text-primary-fg hover:opacity-90 active:opacity-80",
  subtle:
    "bg-surface-2 text-text hover:bg-border/60",
  ghost:
    "text-muted hover:bg-surface-2 hover:text-text",
  danger:
    "text-danger hover:bg-danger/10",
};

const SIZES: Record<Size, string> = {
  sm: "h-8 px-2.5 text-xs gap-1.5",
  md: "h-9 px-3.5 text-sm gap-2",
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: ReactNode;
}

export function Button({
  variant = "subtle",
  size = "md",
  icon,
  children,
  className = "",
  disabled,
  title,
  ...rest
}: ButtonProps) {
  return (
    <button
      disabled={disabled}
      title={disabled && !title ? "Available in a future update" : title}
      className={[
        "inline-flex items-center justify-center rounded-lg font-medium transition",
        "disabled:cursor-not-allowed disabled:opacity-40",
        VARIANTS[variant],
        SIZES[size],
        className,
      ].join(" ")}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
}
