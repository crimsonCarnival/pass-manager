import {
  ShieldAlert,
  Repeat2,
  Clock3,
  Ruler,
  Gauge,
  ShieldX,
  ChevronRight,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { SectionHeader } from "../../components/ui/SectionHeader";
import { StatCard } from "../../components/ui/StatCard";
import { Meter } from "../../components/ui/Meter";
import { Badge } from "../../components/ui/Badge";

// Placeholder figures for layout only — no vault analysis runs yet.
const RECOMMENDATIONS: { icon: LucideIcon; text: string; tone: "danger" | "warning" }[] = [
  { icon: ShieldX, text: "Replace the reused Steam password", tone: "danger" },
  { icon: Repeat2, text: "Amazon and Gmail share a password", tone: "warning" },
  { icon: Clock3, text: "Update your banking password — over a year old", tone: "warning" },
];

export function HealthView() {
  return (
    <div className="mx-auto h-full max-w-4xl overflow-y-auto px-8 py-6">
      <SectionHeader
        title="Password health"
        description="A preview of the health dashboard. Figures are placeholders — real scoring, reuse detection and breach checks (HIBP k-anonymity) arrive in the health slice."
      />

      {/* Score hero */}
      <div className="mt-6 rounded-2xl border border-border bg-surface p-6">
        <div className="flex items-end justify-between">
          <div>
            <div className="text-xs font-medium uppercase tracking-wider text-muted">
              Overall security score
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-4xl font-semibold tracking-tight text-warning">
                72
              </span>
              <span className="text-lg text-muted">/ 100</span>
            </div>
          </div>
          <Badge tone="warning">Needs attention</Badge>
        </div>
        <div className="mt-4">
          <Meter value={72} tone="warning" />
        </div>
      </div>

      {/* Stats */}
      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard icon={ShieldAlert} label="Weak passwords" value={2} tone="danger" hint="Below strength target" />
        <StatCard icon={Repeat2} label="Reused passwords" value={2} tone="warning" hint="Across 3 entries" />
        <StatCard icon={ShieldX} label="Breached" value="—" tone="neutral" hint="Not scanned yet" />
        <StatCard icon={Clock3} label="Old passwords" value={1} tone="warning" hint="Older than 12 months" />
        <StatCard icon={Ruler} label="Avg. length" value={16} tone="success" hint="Healthy" />
        <StatCard icon={Gauge} label="Avg. strength" value="Good" tone="success" hint="~78 bits" />
      </div>

      {/* Recommendations */}
      <div className="mt-6">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">
          Recommendations
        </h2>
        <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
          {RECOMMENDATIONS.map((r, i) => (
            <li key={i} className="flex items-center gap-3 px-4 py-3">
              <span
                className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                  r.tone === "danger"
                    ? "bg-danger/10 text-danger"
                    : "bg-warning/10 text-warning"
                }`}
              >
                <r.icon size={16} />
              </span>
              <span className="flex-1 text-sm">{r.text}</span>
              <ChevronRight size={16} className="text-muted" />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
