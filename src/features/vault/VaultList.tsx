import { Star, ShieldCheck, StickyNote, CreditCard } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { SearchBar } from "../../components/ui/SearchBar";
import { Favicon } from "../../components/ui/Favicon";
import { Badge } from "../../components/ui/Badge";
import { formatRelative } from "../../utils/time";
import type { ItemSummary, ItemType } from "../../types";
import { isMobilePlatform } from "../../utils/platform";

const TYPE_ICONS: Partial<Record<ItemType, LucideIcon>> = {
  secure_note: StickyNote,
  credit_card: CreditCard,
};

interface VaultListProps {
  items: ItemSummary[];
  query: string;
  onQueryChange: (q: string) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

export function VaultList({
  items,
  query,
  onQueryChange,
  selectedId,
  onSelect,
}: VaultListProps) {
  return (
    <div
      className={[
        "flex shrink-0 flex-col border-r border-border",
        isMobilePlatform() ? "w-full" : "w-80",
      ].join(" ")}
    >
      <div className="border-b border-border p-3">
        <SearchBar
          value={query}
          onChange={onQueryChange}
          placeholder="Search vault…"
        />
      </div>

      <div className="flex items-center justify-between px-4 py-2 text-[11px] uppercase tracking-wide text-muted">
        <span>{items.length} entries</span>
      </div>

      <ul className="flex-1 overflow-y-auto px-2 pb-2">
        {items.length === 0 ? (
          <li className="px-3 py-10 text-center text-sm text-muted">
            {query
              ? `No entries match "${query}".`
              : "No entries yet. Create your first one."}
          </li>
        ) : (
          items.map((item) => (
            <VaultListItem
              key={item.id}
              item={item}
              active={item.id === selectedId}
              onClick={() => onSelect(item.id)}
            />
          ))
        )}
      </ul>
    </div>
  );
}

function VaultListItem({
  item,
  active,
  onClick,
}: {
  item: ItemSummary;
  active: boolean;
  onClick: () => void;
}) {
  const has2fa = item.tags.includes("2fa");
  const TypeIcon = TYPE_ICONS[item.itemType];

  return (
    <li>
      <button
        onClick={onClick}
        aria-current={active}
        className={[
          "mb-1 flex w-full items-center gap-3 rounded-lg px-2.5 py-2.5 text-left transition",
          active ? "bg-primary/10" : "hover:bg-surface-2",
        ].join(" ")}
      >
        <Favicon name={item.title} website={item.website} size="md" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-sm font-medium">{item.title}</span>
            {item.favorite && (
              <Star size={12} className="shrink-0 fill-warning text-warning" />
            )}
            {has2fa && (
              <ShieldCheck size={12} className="shrink-0 text-success" />
            )}
            {TypeIcon && <TypeIcon size={12} className="shrink-0 text-muted" />}
          </div>
          {/* Username is encrypted and not part of ItemSummary — showing it here
              would require decrypting every row just to render the list, which
              defeats the point of the plaintext/encrypted field split. Website
              is plaintext and a reasonable substitute subtitle. */}
          <div className="truncate text-xs text-muted">
            {item.website || item.category}
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            <Badge tone="neutral">{item.category}</Badge>
            <span className="truncate text-[11px] text-muted">
              {formatRelative(item.modifiedAt)}
            </span>
          </div>
        </div>
      </button>
    </li>
  );
}
