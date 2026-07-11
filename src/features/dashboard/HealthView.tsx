import { useEffect, useState } from "react";
import {
  ShieldAlert,
  Repeat2,
  Clock3,
  Ruler,
  Gauge,
  ShieldX,
  ChevronRight,
  RefreshCw,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { SectionHeader } from "../../components/ui/SectionHeader";
import { StatCard } from "../../components/ui/StatCard";
import { Meter } from "../../components/ui/Meter";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { useAppStore } from "../../store/useAppStore";
import { vaultService } from "../../services/vault";
import type { BreachStatusEntry, HealthReport, ItemHealth } from "../../types";

function scoreTone(score: number): "danger" | "warning" | "success" {
  if (score < 50) return "danger";
  if (score < 80) return "warning";
  return "success";
}

const SCORE_TEXT_CLASS: Record<ReturnType<typeof scoreTone>, string> = {
  danger: "text-danger",
  warning: "text-warning",
  success: "text-success",
};

function scoreBadgeLabel(score: number): string {
  if (score < 50) return "Needs attention";
  if (score < 80) return "Fair";
  return "Good";
}

export function HealthView() {
  const pushToast = useAppStore((s) => s.pushToast);
  const setSection = useAppStore((s) => s.setSection);
  const selectItem = useAppStore((s) => s.selectItem);
  const breachCheckEnabled = useAppStore((s) => s.breachCheckEnabled);

  const [report, setReport] = useState<HealthReport | null>(null);
  const [breaches, setBreaches] = useState<BreachStatusEntry[]>([]);
  const [rechecking, setRechecking] = useState(false);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const [health, breachStatus] = await Promise.all([
        vaultService.computeHealth(),
        vaultService.listBreachStatus(),
      ]);
      setReport(health);
      setBreaches(breachStatus);
    } catch {
      pushToast("Couldn't compute password health.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleRecheck() {
    setRechecking(true);
    try {
      const updated = await vaultService.recheckBreaches();
      setBreaches(updated);
      pushToast("Breach check complete.");
    } catch {
      pushToast("Couldn't reach the breach-check service.");
    } finally {
      setRechecking(false);
    }
  }

  function goToItem(itemId: string) {
    selectItem(itemId);
    setSection("vault");
  }

  const breachedCount = breaches.filter((b) => b.breached).length;
  const hasBreachData = breaches.length > 0;

  return (
    <div className="mx-auto h-full max-w-4xl overflow-y-auto px-8 py-6">
      <SectionHeader
        title="Password health"
        description="Weak, reused, and old passwords are detected locally. Breach checking is opt-in (Settings → Security → Privacy)."
      />

      {loading || !report ? (
        <div className="mt-6 text-sm text-muted">Computing…</div>
      ) : (
        <>
          {/* Score hero */}
          <div className="mt-6 rounded-2xl border border-border bg-surface p-6">
            <div className="flex items-end justify-between">
              <div>
                <div className="text-xs font-medium uppercase tracking-wider text-muted">
                  Overall security score
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className={`text-4xl font-semibold tracking-tight ${SCORE_TEXT_CLASS[scoreTone(report.score)]}`}>
                    {report.score}
                  </span>
                  <span className="text-lg text-muted">/ 100</span>
                </div>
              </div>
              <Badge tone={scoreTone(report.score)}>{scoreBadgeLabel(report.score)}</Badge>
            </div>
            <div className="mt-4">
              <Meter value={report.score} tone={scoreTone(report.score)} />
            </div>
          </div>

          {/* Stats */}
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <StatCard icon={ShieldAlert} label="Weak passwords" value={report.weakCount} tone={report.weakCount > 0 ? "danger" : "success"} hint="Below strength target" />
            <StatCard icon={Repeat2} label="Reused passwords" value={report.reusedCount} tone={report.reusedCount > 0 ? "warning" : "success"} hint="Shared across entries" />
            <StatCard
              icon={ShieldX}
              label="Breached"
              value={breachCheckEnabled ? (hasBreachData ? breachedCount : "—") : "—"}
              tone={breachCheckEnabled && hasBreachData ? (breachedCount > 0 ? "danger" : "success") : "neutral"}
              hint={breachCheckEnabled ? (hasBreachData ? "From last check" : "Not checked yet") : "Enable in Settings"}
            />
            <StatCard icon={Clock3} label="Old passwords" value={report.oldCount} tone={report.oldCount > 0 ? "warning" : "success"} hint="Older than 12 months" />
            <StatCard icon={Ruler} label="Avg. length" value={Math.round(report.avgLength)} tone="neutral" hint="Characters" />
            <StatCard icon={Gauge} label="Avg. strength" value={`${Math.round(report.avgEntropyBits)} bits`} tone="neutral" hint="Entropy" />
          </div>

          {breachCheckEnabled && (
            <div className="mt-4">
              <Button
                variant="subtle"
                size="sm"
                icon={<RefreshCw size={14} className={rechecking ? "animate-spin" : ""} />}
                onClick={() => void handleRecheck()}
                disabled={rechecking}
              >
                {rechecking ? "Checking…" : "Recheck breaches"}
              </Button>
            </div>
          )}

          {/* Recommendations */}
          <div className="mt-6">
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">
              Recommendations
            </h2>
            {report.offenders.length === 0 ? (
              <p className="rounded-xl border border-border bg-surface px-4 py-3 text-sm text-muted">
                No issues found — nice.
              </p>
            ) : (
              <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
                {report.offenders.slice(0, 5).map((o) => (
                  <OffenderRow key={o.itemId} offender={o} onClick={() => goToItem(o.itemId)} />
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function offenderText(o: ItemHealth): { icon: LucideIcon; text: string; tone: "danger" | "warning" } {
  if (o.reused) return { icon: Repeat2, text: `${o.title}'s password is reused elsewhere`, tone: "warning" };
  if (o.weak) return { icon: ShieldX, text: `${o.title}'s password is weak`, tone: "danger" };
  return { icon: Clock3, text: `${o.title}'s password is over a year old`, tone: "warning" };
}

function OffenderRow({ offender, onClick }: { offender: ItemHealth; onClick: () => void }) {
  const { icon: Icon, text, tone } = offenderText(offender);
  return (
    <li>
      <button
        onClick={onClick}
        className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-surface-2"
      >
        <span
          className={`flex h-8 w-8 items-center justify-center rounded-lg ${
            tone === "danger" ? "bg-danger/10 text-danger" : "bg-warning/10 text-warning"
          }`}
        >
          <Icon size={16} />
        </span>
        <span className="flex-1 text-sm">{text}</span>
        <ChevronRight size={16} className="text-muted" />
      </button>
    </li>
  );
}
