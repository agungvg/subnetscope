import type {
  RiskAssessment, SubnetTrend, TrendDelta,
} from "./types.js";
import type { HistoryPoint } from "./store.js";

function delta(from: number | null, to: number | null): TrendDelta | null {
  if (from === null || to === null) return null;
  return {
    from, to, abs: to - from,
    relPct: from === 0 ? null : ((to - from) / Math.abs(from)) * 100,
  };
}

/**
 * Trend vs the recorded history point closest to 24h before the
 * current overview (so a snapshot taken seconds ago does not produce
 * a meaningless near-zero window when older history exists). History is only ever recorded from real live
 * snapshots (CLI/server `snapshot`, or `npm run seed-history` which
 * records the committed live fixture then a live snapshot) — never
 * backfilled. With fewer than one prior point the trend is honestly
 * `insufficient_history`.
 */
export function computeTrend(
  history: HistoryPoint[],
  current: RiskAssessment,
  currentAt: string,
): SubnetTrend {
  const prior = [...history]
    .filter((p) => p.at < currentAt && p.subnets[String(current.netuid)])
    .sort((a, b) => a.at.localeCompare(b.at));
  const pointsForSubnet = history.filter(
    (p) => p.subnets[String(current.netuid)],
  ).length;
  const empty = {
    emissionPercent: null, priceTao: null, poolTao: null,
    registeredNeurons: null,
  };
  if (prior.length === 0) {
    return {
      status: "insufficient_history",
      historyPoints: pointsForSubnet,
      previousAt: null,
      currentAt,
      windowHours: null,
      flagFrom: null,
      scoreFrom: null,
      deltas: empty,
      note: "insufficient history — record snapshots over time " +
        "(subnetscope snapshot, or SNAPSHOT_INTERVAL_MIN on the server); " +
        "no trend is fabricated from a single point",
    };
  }
  const target = Date.parse(currentAt) - 24 * 3_600_000;
  const prev = prior.reduce((best, p) =>
    Math.abs(Date.parse(p.at) - target) < Math.abs(Date.parse(best.at) - target)
      ? p : best);
  const p = prev.subnets[String(current.netuid)];
  const s = current.snapshot;
  const windowHours =
    (Date.parse(currentAt) - Date.parse(prev.at)) / 3_600_000;
  return {
    status: "ok",
    historyPoints: pointsForSubnet,
    previousAt: prev.at,
    currentAt,
    windowHours,
    flagFrom: p.flag,
    scoreFrom: p.score,
    deltas: {
      emissionPercent: delta(p.emissionPercent, s.emissionPercent),
      priceTao: delta(p.priceTao, s.priceTao),
      poolTao: delta(p.poolTao, s.poolTao),
      registeredNeurons: delta(p.registeredNeurons, s.registeredNeurons),
    },
    note: `vs recorded snapshot at ${prev.at} (closest to 24h ago; ` +
      `${windowHours.toFixed(2)}h window, real recorded history only)`,
  };
}

/** Attach trends to assessments in place; returns them for chaining. */
export function attachTrends(
  history: HistoryPoint[],
  assessments: RiskAssessment[],
  currentAt: string,
): RiskAssessment[] {
  for (const a of assessments) a.trend = computeTrend(history, a, currentAt);
  return assessments;
}
