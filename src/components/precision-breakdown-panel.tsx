"use client";

import { PRECISION_EXPLANATION, type PrecisionBreakdown, type PrecisionFactor } from "@/lib/precision";

interface PrecisionBreakdownPanelProps {
  efficiency: number;
  breakdown?: PrecisionBreakdown;
}

function getFactorBadge(factor: PrecisionFactor): { symbol: string; className: string } {
  if (factor.kind === "deduction") {
    if (factor.points === 0) {
      return {
        symbol: "✓",
        className: "border-emerald-300 bg-emerald-50 text-emerald-900",
      };
    }
    return {
      symbol: "−",
      className: "border-amber-300 bg-amber-50 text-amber-950",
    };
  }
  if (factor.statusLabel === "Gap") {
    return {
      symbol: "!",
      className: "border-amber-400 bg-amber-50 text-amber-950",
    };
  }
  return {
    symbol: "✓",
    className: "border-sky-300 bg-sky-50 text-sky-950",
  };
}

export function PrecisionBreakdownPanel({
  efficiency,
  breakdown,
}: PrecisionBreakdownPanelProps) {
  return (
    <section
      aria-label="Precision score explanation and breakdown"
      className="mt-3 rounded-2xl border border-slate-200 bg-slate-50 p-3 text-left"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-900">
          Precision Breakdown
        </h3>
        <span className="text-xs font-extrabold text-sky-800">{efficiency}% overall</span>
      </div>

      {/* Plain-language explanation readable in place */}
      <p className="mt-1 text-[11px] leading-relaxed text-slate-700">
        {PRECISION_EXPLANATION}
      </p>

      {breakdown ? (
        <>
          <div className="mt-2.5 space-y-2">
            {breakdown.factors.map((factor) => {
              const badge = getFactorBadge(factor);
              const barPercent =
                factor.kind === "reward"
                  ? factor.maxPoints > 0
                    ? Math.max(0, Math.min(100, (factor.points / factor.maxPoints) * 100))
                    : 100
                  : factor.maxPoints > 0
                    ? Math.max(0, Math.min(100, (Math.abs(factor.points) / factor.maxPoints) * 100))
                    : 0;
              const pointsText =
                factor.kind === "reward"
                  ? `+${factor.points}/${factor.maxPoints}`
                  : factor.points === 0
                    ? "0 pts"
                    : `${factor.points} pts`;

              return (
                <div
                  key={factor.id}
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className={`inline-flex shrink-0 items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${badge.className}`}
                      >
                        <span aria-hidden="true">{badge.symbol}</span>
                        <span>{factor.statusLabel}</span>
                      </span>
                      <span className="truncate text-xs font-bold text-slate-900">
                        {factor.label}
                      </span>
                    </div>
                    <span className="shrink-0 text-xs font-extrabold text-slate-900">
                      {pointsText}
                    </span>
                  </div>

                  <div className="mt-1.5 flex items-center gap-2">
                    <div
                      className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200"
                      role="progressbar"
                      aria-label={factor.label}
                      aria-valuenow={Math.round(barPercent)}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      <div
                        className={`h-full rounded-full transition-all motion-reduce:transition-none ${
                          factor.kind === "deduction"
                            ? "bg-amber-500"
                            : factor.statusLabel === "Gap"
                              ? "bg-amber-600"
                              : "bg-sky-600"
                        }`}
                        style={{ width: `${barPercent}%` }}
                      />
                    </div>
                    <span className="shrink-0 text-[10px] font-semibold text-slate-600">
                      {factor.metricText}
                    </span>
                  </div>

                  <p className="mt-1 text-[11px] leading-snug text-slate-700">{factor.detail}</p>
                </div>
              );
            })}
          </div>

          {breakdown.tip && (
            <p className="mt-2.5 rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-2 text-[11px] font-semibold leading-snug text-sky-950">
              {breakdown.tip}
            </p>
          )}
        </>
      ) : (
        <p className="mt-2 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-[11px] leading-relaxed text-slate-700">
          Saved before detailed breakdowns were added. Your {efficiency}% score is kept as-is —
          replay this job anytime to record a new precision score and full breakdown.
        </p>
      )}
    </section>
  );
}
