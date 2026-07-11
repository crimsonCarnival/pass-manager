import { useState } from "react";
import { ShieldCheck, Lock, Eye, EyeOff, AlertTriangle } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { isVaultError } from "../services/vault";

const MIN_LENGTH = 8;

export function VaultSetup() {
  const createVault = useAppStore((s) => s.createVault);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const tooShort = password.length > 0 && password.length < MIN_LENGTH;
  const mismatch = confirm.length > 0 && password !== confirm;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < MIN_LENGTH) {
      setError(`Master password must be at least ${MIN_LENGTH} characters.`);
      return;
    }
    if (password !== confirm) {
      setError("Passwords don't match.");
      return;
    }
    setSubmitting(true);
    try {
      await createVault(password);
    } catch (err) {
      setError(
        isVaultError(err)
          ? `Couldn't create vault (${err.kind}).`
          : "Couldn't create vault.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex h-full w-full items-center justify-center bg-bg px-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-2xl border border-border bg-surface p-8 shadow-xl"
      >
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <ShieldCheck size={30} />
          </div>
          <h1 className="text-xl font-semibold">Create your vault</h1>
          <p className="mt-1 text-sm text-muted">
            Choose a master password to encrypt it
          </p>
        </div>

        <label htmlFor="master-password" className="mb-2 block text-xs font-medium text-muted">
          Master password
        </label>
        <div className="relative">
          <Lock
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            id="master-password"
            type={show ? "text" : "password"}
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 8 characters"
            className="w-full rounded-lg border border-border bg-surface-2 py-2.5 pl-9 pr-10 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/30"
          />
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            aria-label={show ? "Hide password" : "Show password"}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-muted transition hover:bg-surface hover:text-text"
          >
            {show ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
        {tooShort && (
          <p className="mt-1.5 text-xs text-warning">
            At least {MIN_LENGTH} characters.
          </p>
        )}

        <label htmlFor="confirm-password" className="mb-2 mt-4 block text-xs font-medium text-muted">
          Confirm password
        </label>
        <input
          id="confirm-password"
          type={show ? "text" : "password"}
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          placeholder="Repeat password"
          className="w-full rounded-lg border border-border bg-surface-2 px-3 py-2.5 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/30"
        />
        {mismatch && (
          <p className="mt-1.5 text-xs text-danger">Passwords don't match.</p>
        )}

        {error && <p className="mt-3 text-xs text-danger">{error}</p>}

        <button
          type="submit"
          disabled={submitting}
          className="mt-5 w-full rounded-lg bg-primary py-2.5 text-sm font-medium text-primary-fg transition hover:opacity-90 active:opacity-80 disabled:opacity-50"
        >
          {submitting ? "Creating vault…" : "Create vault"}
        </button>

        <p className="mt-5 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-[11px] leading-relaxed text-warning">
          <AlertTriangle size={13} className="mt-0.5 shrink-0" />
          There's no password recovery. If you forget your master password,
          your vault can't be decrypted.
        </p>
      </form>
    </div>
  );
}
