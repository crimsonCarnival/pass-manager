import type { ReactNode } from "react";

/** Horizontal toolbar container. Always visible above a working area. */
export function Toolbar({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 border-b border-border bg-surface px-3 py-2.5">
      {children}
    </div>
  );
}

/** Pushes subsequent toolbar items to the right. */
export function ToolbarSpacer() {
  return <div className="flex-1" />;
}

/** Thin vertical divider between toolbar groups. */
export function ToolbarDivider() {
  return <div className="mx-1 h-5 w-px bg-border" />;
}
