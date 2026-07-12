import { useEffect, useState } from "react";
import { X, Eye, EyeOff, Plus, Trash2, KeyRound, StickyNote, CreditCard } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Button } from "../../components/ui/Button";
import { useAppStore } from "../../store/useAppStore";
import { vaultService } from "../../services/vault";
import { parseTotpEntry } from "../../utils/totp";
import { isMobilePlatform } from "../../utils/platform";
import type { CustomFieldInput, ItemDetail, ItemSummary, ItemType, VaultCategory } from "../../types";

const CATEGORIES: VaultCategory[] = [
  "Personal",
  "Work",
  "Finance",
  "Shopping",
  "Gaming",
];

const TYPES: { id: ItemType; label: string; icon: LucideIcon }[] = [
  { id: "login", label: "Login", icon: KeyRound },
  { id: "secure_note", label: "Secure Note", icon: StickyNote },
  { id: "credit_card", label: "Credit Card", icon: CreditCard },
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
  const [itemType, setItemType] = useState<ItemType>(initial?.itemType ?? "login");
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
  const [customFields, setCustomFields] = useState<CustomFieldInput[]>(
    initial?.customFields.map((f) => ({ label: f.label, value: f.value, hidden: f.hidden })) ?? [],
  );

  // Credit card: number/cvv/pin aren't included in ItemDetail (reveal-on-demand,
  // same trust boundary as the password field) — fetched once on entering edit
  // mode so the "replace all fields together" update semantics don't silently
  // blank out fields the user didn't intend to touch.
  const [cardholder, setCardholder] = useState(initial?.creditCard?.cardholder ?? "");
  const [expiry, setExpiry] = useState(initial?.creditCard?.expiry ?? "");
  const [cardNumber, setCardNumber] = useState("");
  const [cvv, setCvv] = useState("");
  const [pin, setPin] = useState("");
  const [showCardSecrets, setShowCardSecrets] = useState(mode === "create");
  const [loadingCardSecrets, setLoadingCardSecrets] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const passwordRequired = mode === "create" && itemType === "login";
  const hadTotp = mode === "edit" && (initial?.hasTotp ?? false);

  useEffect(() => {
    if (mode !== "edit" || itemType !== "credit_card" || !initial) return;
    setLoadingCardSecrets(true);
    vaultService
      .revealCreditCard(initial.id)
      .then((secrets) => {
        setCardNumber(secrets.cardNumber ?? "");
        setCvv(secrets.cvv ?? "");
        setPin(secrets.pin ?? "");
      })
      .catch(() => setError("Couldn't load the existing card details."))
      .finally(() => setLoadingCardSecrets(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, itemType, initial?.id]);

  function addCustomField() {
    setCustomFields((f) => [...f, { label: "", value: "", hidden: false }]);
  }

  function updateCustomField(index: number, patch: Partial<CustomFieldInput>) {
    setCustomFields((f) => f.map((field, i) => (i === index ? { ...field, ...patch } : field)));
  }

  function removeCustomField(index: number) {
    setCustomFields((f) => f.filter((_, i) => i !== index));
  }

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

    const totp = itemType === "login" && totpEntry.trim() ? parseTotpEntry(totpEntry) : null;
    if (itemType === "login" && totpEntry.trim() && !totp) {
      setError("Couldn't read that TOTP secret or URI.");
      return;
    }

    setSaving(true);
    const tagList = tags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    const cleanCustomFields = customFields
      .map((f) => ({ label: f.label.trim(), value: f.value, hidden: f.hidden }))
      .filter((f) => f.label);
    const creditCard =
      itemType === "credit_card"
        ? {
            cardholder: cardholder.trim() || null,
            cardNumber: cardNumber.trim() || null,
            expiry: expiry.trim() || null,
            cvv: cvv.trim() || null,
            pin: pin.trim() || null,
          }
        : null;
    const effectivePassword = itemType === "login" ? password : "";

    try {
      let summary: ItemSummary;
      if (mode === "create") {
        summary = await vaultService.createItem({
          title: title.trim(),
          website: itemType === "login" ? website.trim() || null : null,
          category,
          tags: tagList,
          username: itemType === "login" ? username.trim() || null : null,
          email: itemType === "login" ? email.trim() || null : null,
          password: effectivePassword,
          notes: notes.trim() || null,
          totp,
          itemType,
          creditCard,
          customFields: cleanCustomFields,
        });
        pushToast("Entry created.");
      } else {
        summary = await vaultService.updateItem(initial!.id, {
          title: title.trim(),
          website: itemType === "login" ? website.trim() || null : null,
          category,
          tags: tagList,
          favorite: initial!.favorite,
          username: itemType === "login" ? username.trim() || null : null,
          email: itemType === "login" ? email.trim() || null : null,
          password: itemType === "login" ? password || null : null,
          notes: notes.trim() || null,
          totp,
          removeTotp,
          creditCard,
          customFields: cleanCustomFields,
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
          {mode === "create" ? (
            <Field label="Type">
              <div className="flex gap-1 rounded-lg border border-border p-0.5">
                {TYPES.map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setItemType(id)}
                    aria-pressed={itemType === id}
                    className={[
                      "flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition",
                      itemType === id
                        ? "bg-primary text-white"
                        : "text-muted hover:bg-surface-2 hover:text-text",
                    ].join(" ")}
                  >
                    <Icon size={13} />
                    {label}
                  </button>
                ))}
              </div>
            </Field>
          ) : (
            <Field label="Type">
              <div className="flex items-center gap-1.5 rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-muted">
                {(() => {
                  const t = TYPES.find((t) => t.id === itemType)!;
                  const Icon = t.icon;
                  return (
                    <>
                      <Icon size={14} />
                      {t.label}
                    </>
                  );
                })()}
              </div>
            </Field>
          )}

          <Field label="Title">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={inputClass}
              autoFocus={!focusTotp}
            />
          </Field>

          {itemType === "login" && (
            <>
              <Field label="Website">
                <input
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  className={inputClass}
                  placeholder="example.com"
                />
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
            </>
          )}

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

          {itemType === "login" && (
            <>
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
            </>
          )}

          {itemType === "credit_card" && (
            <>
              <Field label="Cardholder name">
                <input
                  value={cardholder}
                  onChange={(e) => setCardholder(e.target.value)}
                  className={inputClass}
                  disabled={loadingCardSecrets}
                />
              </Field>
              <Field label="Card number">
                <div className="relative">
                  <input
                    type={showCardSecrets ? "text" : "password"}
                    value={cardNumber}
                    onChange={(e) => setCardNumber(e.target.value)}
                    className={`${inputClass} pr-9 font-mono`}
                    disabled={loadingCardSecrets}
                    placeholder={loadingCardSecrets ? "Loading…" : undefined}
                  />
                  <button
                    type="button"
                    onClick={() => setShowCardSecrets((s) => !s)}
                    aria-label={showCardSecrets ? "Hide card details" : "Show card details"}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted hover:bg-surface-2 hover:text-text"
                  >
                    {showCardSecrets ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
              </Field>
              <div className={["grid gap-3", isMobilePlatform() ? "grid-cols-1" : "grid-cols-3"].join(" ")}>
                <Field label="Expiry">
                  <input
                    value={expiry}
                    onChange={(e) => setExpiry(e.target.value)}
                    className={inputClass}
                    placeholder="MM/YY"
                    disabled={loadingCardSecrets}
                  />
                </Field>
                <Field label="CVV">
                  <input
                    type={showCardSecrets ? "text" : "password"}
                    value={cvv}
                    onChange={(e) => setCvv(e.target.value)}
                    className={`${inputClass} font-mono`}
                    disabled={loadingCardSecrets}
                  />
                </Field>
                <Field label="PIN">
                  <input
                    type={showCardSecrets ? "text" : "password"}
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    className={`${inputClass} font-mono`}
                    disabled={loadingCardSecrets}
                  />
                </Field>
              </div>
            </>
          )}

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

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-xs font-medium text-muted">Custom fields</span>
              <button
                type="button"
                onClick={addCustomField}
                className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-primary hover:bg-primary/10"
              >
                <Plus size={12} />
                Add field
              </button>
            </div>
            <div className="space-y-2">
              {customFields.map((field, i) => (
                <div
                  key={i}
                  className={isMobilePlatform() ? "space-y-1.5" : "flex items-center gap-1.5"}
                >
                  <input
                    value={field.label}
                    onChange={(e) => updateCustomField(i, { label: e.target.value })}
                    className={[inputClass, isMobilePlatform() ? "w-full" : "w-28 shrink-0"].join(" ")}
                    placeholder="Label"
                  />
                  <div className={isMobilePlatform() ? "flex items-center gap-1.5" : "contents"}>
                    <input
                      type={field.hidden ? "password" : "text"}
                      value={field.value}
                      onChange={(e) => updateCustomField(i, { value: e.target.value })}
                      className={inputClass}
                      placeholder="Value"
                    />
                    <button
                      type="button"
                      onClick={() => updateCustomField(i, { hidden: !field.hidden })}
                      aria-label={field.hidden ? "Show field" : "Hide field"}
                      title={field.hidden ? "Currently masked" : "Currently visible"}
                      className="shrink-0 rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-text"
                    >
                      {field.hidden ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeCustomField(i)}
                      aria-label="Remove field"
                      className="shrink-0 rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-danger"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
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
