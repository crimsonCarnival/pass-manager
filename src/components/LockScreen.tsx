import { useState } from "react";
import { ShieldCheck, Lock, Eye, EyeOff } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { isVaultError } from "../services/vault";

export function LockScreen() {
  const unlock = useAppStore((s) => s.unlock);
  const [value, setValue] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await unlock(value);
    } catch (err) {
      setError(
        isVaultError(err) && err.kind === "WrongPassword"
          ? "Incorrect master password."
          : "Couldn't unlock the vault.",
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
          <h1 className="text-xl font-semibold">myPsswds</h1>
          <p className="mt-1 text-sm text-muted">
            Enter your master password to unlock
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
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setError(null);
            }}
            placeholder="••••••••••••"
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

        {error && <p className="mt-2 text-xs text-danger">{error}</p>}

        <button
          type="submit"
          disabled={submitting}
          className="mt-5 w-full rounded-lg bg-primary py-2.5 text-sm font-medium text-primary-fg transition hover:opacity-90 active:opacity-80 disabled:opacity-50"
        >
          {submitting ? "Unlocking…" : "Unlock"}
        </button>
      </form>
    </div>
  );
}
