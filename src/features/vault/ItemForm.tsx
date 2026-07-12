import { useState } from "react";
import { X, Eye, EyeOff } from "lucide-react";
import { Button } from "../../components/ui/Button";
import { useAppStore } from "../../store/useAppStore";
import { vaultService } from "../../services/vault";
import { parseTotpEntry } from "../../utils/totp";
import type { ItemDetail, ItemSummary, VaultCategory } from "../../types";

const CATEGORIES: VaultCategory[] = [
  "Personal",
  "Work",
  "Finance",
  "Shopping",
  "Gaming",
];

const inputClass =
  "w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/30";

interface ItemFormProps {
  mode: "create" | "edit";
  initial: ItemDetail | null;
  /** Pre-fills the password field, e.g. from the generator. Create mode only. */
  initialPassword?: string;
  /** Autofocuses the TOTP field instead of Title — used by the "Add" affordance. */
  focusTotp?: boolean;
  onClose: () => void;
  onSaved: (summary: ItemSummary) => void;
}

export function ItemForm({ mode, initial, initialPassword, focusTotp, onClose, onSaved }: ItemFormProps) {
  const pushToast = useAppStore((s) => s.pushToast);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [website, setWebsite] = useState(initial?.website ?? "");
  const [category, setCategory] = useState<VaultCategory>(
    (initial?.category as VaultCategory) ?? "Personal",
  );
  const [username, setUsername] = useState(initial?.username ?? "");
  const [email, setEmail] = useState(initial?.email ?? "");
  const [password, setPassword] = useState(initialPassword ?? "");
  const [showPassword, setShowPassword] = useState(false);
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [tags, setTags] = useState(initial?.tags.join(", ") ?? "");
  const [totpEntry, setTotpEntry] = useState("");
  const [removeTotp, setRemoveTotp] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const passwordRequired = mode === "create";
  const hadTotp = mode === "edit" && (initial?.hasTotp ?? false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError("Title is required.");
      return;
    }
    if (passwordRequired && !password) {
      setError("Password is required.");
      return;
    }

    const totp = totpEntry.trim() ? parseTotpEntry(totpEntry) : null;
    if (totpEntry.trim() && !totp) {
      setError("Couldn't read that TOTP secret or URI.");
      return;
    }

    setSaving(true);
    const tagList = tags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    try {
      let summary: ItemSummary;
      if (mode === "create") {
        summary = await vaultService.createItem({
          title: title.trim(),
          website: website.trim() || null,
          category,
          tags: tagList,
          username: username.trim() || null,
          email: email.trim() || null,
          password,
          notes: notes.trim() || null,
          totp,
        });
        pushToast("Entry created.");
      } else {
        summary = await vaultService.updateItem(initial!.id, {
          title: title.trim(),
          website: website.trim() || null,
          category,
          tags: tagList,
          favorite: initial!.favorite,
          username: username.trim() || null,
          email: email.trim() || null,
          password: password || null,
          notes: notes.trim() || null,
          totp,
          removeTotp,
        });
        pushToast("Entry updated.");
      }
      onSaved(summary);
    } catch {
      setError("Couldn't save this entry.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-overlay)] px-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-surface p-6 shadow-xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">
            {mode === "create" ? "New entry" : "Edit entry"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-text"
          >
            <X size={16} />
          </button>
        </div>

        <div className="space-y-3">
          <Field label="Title">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={inputClass}
              autoFocus={!focusTotp}
            />
          </Field>
          <Field label="Website">
            <input
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              className={inputClass}
              placeholder="example.com"
            />
          </Field>
          <Field label="Category">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as VaultCategory)}
              className={inputClass}
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Username">
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className={inputClass}
            />
          </Field>
          <Field label="Email">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={inputClass}
            />
          </Field>
          <Field
            label={
              mode === "create"
                ? "Password"
                : "Password (leave blank to keep current)"
            }
          >
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`${inputClass} pr-9`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted hover:bg-surface-2 hover:text-text"
              >
                {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </Field>
          <Field
            label={
              hadTotp
                ? "TOTP secret (leave blank to keep current)"
                : "TOTP secret (base32, or paste an otpauth:// URI)"
            }
          >
            <input
              value={totpEntry}
              onChange={(e) => {
                setTotpEntry(e.target.value);
                if (e.target.value) setRemoveTotp(false);
              }}
              autoFocus={focusTotp}
              disabled={removeTotp}
              className={`${inputClass} font-mono disabled:opacity-50`}
              placeholder={hadTotp ? "••••••••••••" : "JBSWY3DPEHPK3PXP"}
            />
            {hadTotp && (
              <label className="mt-1.5 flex items-center gap-1.5 text-xs text-muted">
                <input
                  type="checkbox"
                  checked={removeTotp}
                  onChange={(e) => {
                    setRemoveTotp(e.target.checked);
                    if (e.target.checked) setTotpEntry("");
                  }}
                />
                Remove TOTP from this entry
              </label>
            )}
          </Field>
          <Field label="Notes">
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              className={inputClass}
            />
          </Field>
          <Field label="Tags (comma separated)">
            <input
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              className={inputClass}
              placeholder="work, 2fa"
            />
          </Field>
        </div>

        {error && <p className="mt-3 text-xs text-danger">{error}</p>}

        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm" disabled={saving}>
            {saving ? "Saving…" : mode === "create" ? "Create entry" : "Save changes"}
          </Button>
        </div>
      </form>
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-muted">
        {label}
      </span>
      {children}
    </label>
  );
}
