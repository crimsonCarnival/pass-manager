import { useCallback, useEffect, useState } from "react";
import { KeyRound } from "lucide-react";
import { useAppStore } from "../../store/useAppStore";
import { vaultService } from "../../services/vault";
import type { ItemDetail, ItemSummary } from "../../types";
import { VaultToolbar } from "./VaultToolbar";
import { VaultList } from "./VaultList";
import { VaultDetail } from "./VaultDetail";
import { ItemForm } from "./ItemForm";

export function VaultView() {
  const selectedItemId = useAppStore((s) => s.selectedItemId);
  const selectItem = useAppStore((s) => s.selectItem);
  const pushToast = useAppStore((s) => s.pushToast);

  const [items, setItems] = useState<ItemSummary[]>([]);
  const [query, setQuery] = useState("");
  const [detail, setDetail] = useState<ItemDetail | null>(null);
  const [formOpen, setFormOpen] = useState<"create" | "edit" | null>(null);
  const [focusTotp, setFocusTotp] = useState(false);

  const refreshItems = useCallback(async () => {
    try {
      const result = await vaultService.listItems();
      setItems(result);
    } catch {
      pushToast("Couldn't load vault items.");
    }
  }, [pushToast]);

  useEffect(() => {
    refreshItems();
  }, [refreshItems]);

  useEffect(() => {
    if (!selectedItemId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    vaultService.getItem(selectedItemId).then(
      (d) => {
        if (!cancelled) setDetail(d);
      },
      () => {
        if (!cancelled) {
          setDetail(null);
          pushToast("Couldn't load that entry.");
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [selectedItemId, pushToast]);

  const filtered = items.filter((it) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return [it.title, it.website ?? "", ...it.tags].some((f) =>
      f.toLowerCase().includes(q),
    );
  });

  async function handleDelete(id: string) {
    try {
      await vaultService.deleteItem(id);
      selectItem(null);
      await refreshItems();
      pushToast("Entry deleted.");
    } catch {
      pushToast("Couldn't delete that entry.");
    }
  }

  async function handleToggleFavorite(id: string) {
    try {
      await vaultService.toggleFavorite(id);
      await refreshItems();
      if (useAppStore.getState().selectedItemId === id) {
        const d = await vaultService.getItem(id);
        setDetail(d);
      }
    } catch {
      pushToast("Couldn't update favorite.");
    }
  }

  return (
    <div className="flex h-full flex-col">
      <VaultToolbar onNewEntry={() => setFormOpen("create")} />
      <div className="flex min-h-0 flex-1">
        <VaultList
          items={filtered}
          query={query}
          onQueryChange={setQuery}
          selectedId={selectedItemId}
          onSelect={selectItem}
        />
        <div className="min-w-0 flex-1 overflow-y-auto">
          {detail ? (
            <VaultDetail
              key={detail.id}
              item={detail}
              onEdit={(focusOnTotp) => {
                setFocusTotp(Boolean(focusOnTotp));
                setFormOpen("edit");
              }}
              onDelete={() => handleDelete(detail.id)}
              onToggleFavorite={() => handleToggleFavorite(detail.id)}
            />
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

      {formOpen && (
        <ItemForm
          mode={formOpen}
          initial={formOpen === "edit" ? detail : null}
          focusTotp={focusTotp}
          onClose={() => setFormOpen(null)}
          onSaved={async (summary) => {
            setFormOpen(null);
            setFocusTotp(false);
            await refreshItems();
            selectItem(summary.id);
          }}
        />
      )}
    </div>
  );
}
