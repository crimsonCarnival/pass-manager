import { useMemo, useState } from "react";
import { KeyRound } from "lucide-react";
import { useAppStore } from "../../store/useAppStore";
import { mockVault } from "../../data/mockVault";
import { VaultToolbar } from "./VaultToolbar";
import { VaultList } from "./VaultList";
import { VaultDetail } from "./VaultDetail";

export function VaultView() {
  const selectedItemId = useAppStore((s) => s.selectedItemId);
  const selectItem = useAppStore((s) => s.selectItem);
  const [query, setQuery] = useState("");

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return mockVault;
    return mockVault.filter((it) =>
      [it.title, it.username, it.website ?? "", ...it.tags].some((f) =>
        f.toLowerCase().includes(q),
      ),
    );
  }, [query]);

  const selected = mockVault.find((it) => it.id === selectedItemId) ?? null;

  return (
    <div className="flex h-full flex-col">
      <VaultToolbar />
      <div className="flex min-h-0 flex-1">
        <VaultList
          items={items}
          query={query}
          onQueryChange={setQuery}
          selectedId={selectedItemId}
          onSelect={selectItem}
        />
        <div className="min-w-0 flex-1 overflow-y-auto">
          {selected ? (
            <VaultDetail item={selected} />
          ) : (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-2 text-muted">
                <KeyRound size={24} />
              </div>
              <p className="text-sm font-medium">No entry selected</p>
              <p className="mt-1 text-sm text-muted">
                Choose an entry from the list to see its details.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
