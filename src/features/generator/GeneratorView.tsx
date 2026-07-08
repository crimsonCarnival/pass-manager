import { useState } from "react";
import { Copy, RefreshCw, Save, Sparkles } from "lucide-react";
import { SectionHeader } from "../../components/ui/SectionHeader";
import { Button } from "../../components/ui/Button";
import { Slider } from "../../components/ui/Slider";
import { Toggle } from "../../components/ui/Toggle";
import { Meter } from "../../components/ui/Meter";
import { Badge } from "../../components/ui/Badge";
import { useAppStore } from "../../store/useAppStore";

const PRESETS = ["Website", "Banking", "Wi-Fi", "PIN", "API Key", "Passphrase"];

// Static sample. Real generation (CSPRNG) happens in the Rust backend.
const SAMPLE = "kJ8#pW!2mZ$4nQ9xR^7t";

export function GeneratorView() {
  const pushToast = useAppStore((s) => s.pushToast);
  const [length, setLength] = useState(20);
  const [preset, setPreset] = useState("Website");
  const [opts, setOpts] = useState({
    uppercase: true,
    lowercase: true,
    numbers: true,
    symbols: true,
    ambiguous: false,
    pronounceable: false,
  });

  const set = (k: keyof typeof opts) => (v: boolean) =>
    setOpts((o) => ({ ...o, [k]: v }));

  return (
    <div className="mx-auto h-full max-w-3xl overflow-y-auto px-8 py-6">
      <SectionHeader
        title="Password generator"
        description="Preview the generator layout. Passwords are generated in the Rust backend with a cryptographically secure RNG — wiring comes in the generator slice."
      />

      {/* Output */}
      <div className="mt-6 rounded-2xl border border-border bg-surface p-5">
        <div className="flex items-center gap-3">
          <code
            data-selectable
            className="min-w-0 flex-1 truncate font-mono text-lg tracking-tight"
          >
            {SAMPLE}
          </code>
          <Button
            variant="ghost"
            size="sm"
            icon={<RefreshCw size={15} />}
            disabled
            aria-label="Regenerate"
          />
          <Button
            variant="subtle"
            size="sm"
            icon={<Copy size={15} />}
            onClick={() => pushToast("Copy is preview-only until the secure backend lands.")}
          >
            Copy
          </Button>
        </div>
        <div className="mt-4">
          <Meter value={92} tone="success" label="Strength" caption="Excellent · ~92 bits" />
        </div>
        <div className="mt-3 flex items-center gap-4 text-xs text-muted">
          <span>Entropy: <span className="font-mono">92 bits</span></span>
          <span>Est. crack time: <span className="font-mono">centuries</span></span>
        </div>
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
            <Toggle label="Pronounceable" checked={opts.pronounceable} onChange={set("pronounceable")} />
          </div>
          <div className="mt-4 border-t border-border pt-3">
            <Button variant="primary" size="sm" icon={<Save size={14} />} disabled className="w-full">
              Save to vault
            </Button>
            <p className="mt-2 text-center text-[11px] text-muted">
              Saving needs the encrypted vault — available after the crypto slice.
            </p>
          </div>
        </div>
      </div>

      <div className="mt-4">
        <Badge tone="primary" icon={<Sparkles size={11} />}>
          Controls are live; output is a fixed sample
        </Badge>
      </div>
    </div>
  );
}
