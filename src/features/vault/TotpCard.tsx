import { useEffect, useRef, useState } from "react";
import { QrCode, Copy, Eye, EyeOff } from "lucide-react";
import { CardAction } from "../../components/ui/InformationCard";
import { useAppStore } from "../../store/useAppStore";
import { vaultService } from "../../services/vault";
import type { TotpCode } from "../../types";

function formatCode(code: string): string {
  const mid = Math.ceil(code.length / 2);
  return `${code.slice(0, mid)} ${code.slice(mid)}`;
}

interface TotpCardProps {
  itemId: string;
}

export function TotpCard({ itemId }: TotpCardProps) {
  const pushToast = useAppStore((s) => s.pushToast);
  const copyToClipboard = useAppStore((s) => s.copyToClipboard);
  const [current, setCurrent] = useState<TotpCode | null>(null);
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  async function refresh() {
    try {
      const code = await vaultService.getTotpCode(itemId);
      setCurrent(code);
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(refresh, code.secondsRemaining * 1000);
    } catch {
      setCurrent(null);
    }
  }

  useEffect(() => {
    void refresh();
    return () => clearTimeout(timerRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId]);

  async function copyCode() {
    if (!current) return;
    await copyToClipboard(current.code);
    pushToast("Code copied to clipboard.");
  }

  async function toggleRevealSecret() {
    if (revealedSecret !== null) {
      setRevealedSecret(null);
      return;
    }
    try {
      const secret = await vaultService.revealTotpSecret(itemId);
      setRevealedSecret(secret);
    } catch {
      pushToast("Couldn't reveal the TOTP secret.");
    }
  }

  async function copySecret() {
    const secret = revealedSecret ?? (await vaultService.revealTotpSecret(itemId).catch(() => null));
    if (!secret) {
      pushToast("Couldn't reveal the TOTP secret.");
      return;
    }
    await copyToClipboard(secret);
    pushToast("Secret copied to clipboard.");
  }

  const progress = current ? current.secondsRemaining / current.period : 0;

  return (
    <div className="group rounded-xl border border-border bg-surface px-4 py-3 transition hover:border-border/80">
      <div className="flex items-start gap-3">
        <QrCode size={17} className="mt-0.5 shrink-0 text-muted" />
        <div className="min-w-0 flex-1">
          <div className="text-[11px] uppercase tracking-wide text-muted">
            One-time code (TOTP)
          </div>
          <div className="mt-0.5 flex items-center gap-3">
            <span className="font-mono text-lg tracking-widest" data-selectable>
              {current ? formatCode(current.code) : "······"}
            </span>
            {current && (
              <div className="h-1 max-w-16 flex-1 overflow-hidden rounded-full bg-surface-2">
                <div
                  className="h-full rounded-full bg-primary transition-all"
                  style={{ width: `${progress * 100}%` }}
                />
              </div>
            )}
          </div>
          {revealedSecret !== null && (
            <div className="mt-1.5 truncate font-mono text-xs text-muted" data-selectable>
              Secret: {revealedSecret}
            </div>
          )}
        </div>
        <div className="flex items-center gap-0.5 opacity-0 transition group-focus-within:opacity-100 group-hover:opacity-100">
          <CardAction
            icon={revealedSecret !== null ? EyeOff : Eye}
            label={revealedSecret !== null ? "Hide secret" : "Reveal secret"}
            onClick={() => void toggleRevealSecret()}
          />
          <CardAction icon={Copy} label="Copy secret" onClick={() => void copySecret()} />
          <CardAction icon={Copy} label="Copy code" onClick={() => void copyCode()} disabled={!current} />
        </div>
      </div>
    </div>
  );
}
