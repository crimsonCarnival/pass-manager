/**
 * Deterministic monogram avatar. The same title always yields the same hue, so
 * entries stay visually stable and distinguishable at a glance without needing
 * real favicons (those come in a later slice). Colors are derived (HSL from a
 * string hash), not brand hex, so they adapt tastefully in both themes.
 */

function hashHue(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = (h * 31 + input.charCodeAt(i)) % 360;
  }
  return h;
}

const SIZES = {
  sm: "h-8 w-8 text-xs rounded-lg",
  md: "h-10 w-10 text-sm rounded-xl",
  lg: "h-12 w-12 text-base rounded-xl",
} as const;

interface AvatarProps {
  name: string;
  size?: keyof typeof SIZES;
}

export function Avatar({ name, size = "md" }: AvatarProps) {
  const hue = hashHue(name);
  const monogram = name.replace(/[^a-zA-Z0-9]/g, "").slice(0, 2).toUpperCase();

  return (
    <div
      aria-hidden
      className={`flex shrink-0 items-center justify-center font-semibold ${SIZES[size]}`}
      style={{
        backgroundColor: `hsl(${hue} 65% 50% / 0.15)`,
        color: `hsl(${hue} 55% 45%)`,
      }}
    >
      {monogram}
    </div>
  );
}
