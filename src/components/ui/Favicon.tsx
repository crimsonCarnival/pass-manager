import { useState } from "react";
import { Avatar } from "./Avatar";
import { useAppStore } from "../../store/useAppStore";

const SIZES = {
  sm: "h-8 w-8 rounded-lg",
  md: "h-10 w-10 rounded-xl",
  lg: "h-12 w-12 rounded-xl",
} as const;

/** Best-effort hostname extraction — website fields are freeform strings, not validated URLs. */
function hostnameOf(website: string): string {
  const withoutScheme = website.replace(/^[a-z]+:\/\//i, "");
  return withoutScheme.split("/")[0];
}

interface FaviconProps {
  name: string;
  website: string | null;
  size?: keyof typeof SIZES;
}

/** Real site favicon when opted in, falling back to the initials Avatar otherwise. */
export function Favicon({ name, website, size = "md" }: FaviconProps) {
  const showFaviconsEnabled = useAppStore((s) => s.showFaviconsEnabled);
  const [failed, setFailed] = useState(false);

  if (!showFaviconsEnabled || !website || failed) {
    return <Avatar name={name} size={size} />;
  }

  const domain = hostnameOf(website);
  return (
    <img
      src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`}
      alt=""
      aria-hidden
      onError={() => setFailed(true)}
      className={`shrink-0 bg-surface-2 object-contain p-1.5 ${SIZES[size]}`}
    />
  );
}
