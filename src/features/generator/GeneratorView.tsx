import { useEffect, useState } from "react";
import { Copy, RefreshCw, Save, Sparkles } from "lucide-react";
import { SectionHeader } from "../../components/ui/SectionHeader";
import { Button } from "../../components/ui/Button";
import { Slider } from "../../components/ui/Slider";
import { Toggle } from "../../components/ui/Toggle";
import { Meter } from "../../components/ui/Meter";
import { useAppStore } from "../../store/useAppStore";
import { vaultService, isVaultError } from "../../services/vault";
import { ItemForm } from "../vault/ItemForm";
import type { GeneratedPassword, ItemSummary } from "../../types";

const PRESETS = ["Website", "Banking", "Wi-Fi", "PIN", "API Key", "Passphrase"];

const STRENGTH_TONE: Record<GeneratedPassword["strengthLabel"], "danger" | "warning" | "primary" | "success"> = {
  Weak: "danger",
  Fair: "warning",
  Good: "primary",
  Strong: "primary",
  Excellent: "success",
};

/** Rough order-of-magnitude estimate, not a formal crack-time model. */
function crackTimeEstimate(entropyBits: number): string {
  const guessesPerSecond = 1e10;
  const seconds = Math.pow(2, entropyBits) / guessesPerSecond;
  const years = seconds / (60 * 60 * 24 * 365);
  if (years > 1000) return "centuries";
  if (years > 1) return `~${Math.round(years)} years`;
  const days = seconds / (60 * 60 * 24);
  if (days > 1) return `~${Math.round(days)} days`;
  const minutes = seconds / 60;
  if (minutes > 1) return `~${Math.round(minutes)} min`;
  return "instantly";
}

export function GeneratorView() {
  const pushToast = useAppStore((s) => s.pushToast);
  const copyToClipboard = useAppStore((s) => s.copyToClipboard);
  const [length, setLength] = useState(20);
  const [preset, setPreset] = useState("Website");
  const [opts, setOpts] = useState({
    uppercase: true,
    lowercase: true,
    numbers: true,
    symbols: true,
    ambiguous: false,
  });
  const [result, setResult] = useState<GeneratedPassword | null>(null);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSaveForm, setShowSaveForm] = useState(false);

  const set = (k: keyof typeof opts) => (v: boolean) =>
    setOpts((o) => ({ ...o, [k]: v }));

  async function regenerate() {
    setGenerating(true);
    setError(null);
    try {
      const generated = await vaultService.generatePassword({
        length,
        uppercase: opts.uppercase,
        lowercase: opts.lowercase,
        numbers: opts.numbers,
        symbols: opts.symbols,
        excludeAmbiguous: opts.ambiguous,
      });
      setResult(generated);
    } catch (e) {
      setResult(null);
      setError(isVaultError(e) ? e.message ?? "Couldn't generate a password." : "Couldn't generate a password.");
    } finally {
      setGenerating(false);
    }
  }

  useEffect(() => {
    void regenerate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [length, opts.uppercase, opts.lowercase, opts.numbers, opts.symbols, opts.ambiguous]);

  async function handleCopy() {
    if (!result) return;
    await copyToClipboard(result.password);
    pushToast("Password copied to clipboard.");
  }

  function handleSaved(_summary: ItemSummary) {
    setShowSaveForm(false);
    pushToast("Saved to vault.");
  }

  return (
    <div className="mx-auto h-full max-w-3xl overflow-y-auto px-8 py-6">
      <SectionHeader
        title="Password generator"
        description="Generated with a cryptographically secure RNG in the Rust backend."
      />

      {/* Output */}
      <div className="mt-6 rounded-2xl border border-border bg-surface p-5">
        <div className="flex items-center gap-3">
          <code
            data-selectable
            className="min-w-0 flex-1 truncate font-mono text-lg tracking-tight"
          >
            {error ? "—" : result?.password ?? "…"}
          </code>
          <Button
            variant="ghost"
            size="sm"
            icon={<RefreshCw size={15} />}
            onClick={() => void regenerate()}
            disabled={generating}
            aria-label="Regenerate"
          />
          <Button
            variant="subtle"
            size="sm"
            icon={<Copy size={15} />}
            onClick={() => void handleCopy()}
            disabled={!result}
          >
            Copy
          </Button>
        </div>
        {error ? (
          <p className="mt-4 text-xs text-danger">{error}</p>
        ) : (
          result && (
            <>
              <div className="mt-4">
                <Meter
                  value={Math.min(100, (result.entropyBits / 80) * 100)}
                  tone={STRENGTH_TONE[result.strengthLabel]}
                  label="Strength"
                  caption={`${result.strengthLabel} · ~${Math.round(result.entropyBits)} bits`}
                />
              </div>
              <div className="mt-3 flex items-center gap-4 text-xs text-muted">
                <span>Entropy: <span className="font-mono">{Math.round(result.entropyBits)} bits</span></span>
                <span>Est. crack time: <span className="font-mono">{crackTimeEstimate(result.entropyBits)}</span></span>
              </div>
            </>
          )
        )}
      </div>

      {/* Presets */}
      <div className="mt-6">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">
          Presets
        </h2>
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button
              key={p}
              onClick={() => setPreset(p)}
              className={[
                "rounded-full border px-3 py-1.5 text-sm transition",
                preset === p
                  ? "border-primary bg-primary/10 font-medium text-primary"
                  : "border-border text-muted hover:text-text",
              ].join(" ")}
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      {/* Options */}
      <div className="mt-6 grid gap-6 sm:grid-cols-2">
        <div className="rounded-2xl border border-border bg-surface p-5">
          <Slider
            label="Length"
            value={length}
            min={8}
            max={64}
            onChange={setLength}
          />
          <div className="mt-4 space-y-1 border-t border-border pt-3">
            <Toggle label="Uppercase (A–Z)" checked={opts.uppercase} onChange={set("uppercase")} />
            <Toggle label="Lowercase (a–z)" checked={opts.lowercase} onChange={set("lowercase")} />
            <Toggle label="Numbers (0–9)" checked={opts.numbers} onChange={set("numbers")} />
            <Toggle label="Symbols (!@#$)" checked={opts.symbols} onChange={set("symbols")} />
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-surface p-5">
          <div className="mb-1 flex items-center gap-2 text-sm font-medium">
            <Sparkles size={15} className="text-primary" />
            Advanced
          </div>
          <div className="space-y-1">
            <Toggle label="Exclude ambiguous (Il1O0)" checked={opts.ambiguous} onChange={set("ambiguous")} />
          </div>
          <div className="mt-4 border-t border-border pt-3">
            <Button
              variant="primary"
              size="sm"
              icon={<Save size={14} />}
              disabled={!result}
              className="w-full"
              onClick={() => setShowSaveForm(true)}
            >
              Save to vault
            </Button>
          </div>
        </div>
      </div>

      {showSaveForm && result && (
        <ItemForm
          mode="create"
          initial={null}
          initialPassword={result.password}
          onClose={() => setShowSaveForm(false)}
          onSaved={handleSaved}
        />
      )}
    </div>
  );
}
