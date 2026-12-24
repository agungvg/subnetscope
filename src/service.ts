import { fetchOverview, fetchValidatorConcentration } from "./sources.js";
import { assess, assessAll, deregistrationContext } from "./risk.js";
import { loadHistory } from "./store.js";
import { attachTrends, computeTrend } from "./trend.js";
import type { Overview, RiskAssessment, SubnetSnapshot } from "./types.js";

/** 5-minute cache with stale-while-revalidate; cold fetch is ~8-15s. */
const TTL_MS = 5 * 60 * 1000;
let cached: { at: number; data: Overview } | null = null;
let inflight: Promise<Overview> | null = null;

export async function getOverview(force = false): Promise<{ data: Overview; cacheAgeSec: number }> {
  const now = Date.now();
  if (cached && !force && now - cached.at < TTL_MS) {
    return { data: cached.data, cacheAgeSec: Math.round((now - cached.at) / 1000) };
  }
  if (!inflight) {
    inflight = fetchOverview()
      .then((data) => { cached = { at: Date.now(), data }; return data; })
      .finally(() => { inflight = null; });
  }
  if (cached && !force) {
    // Serve stale immediately, refresh in background.
    inflight.catch(() => {});
    return { data: cached.data, cacheAgeSec: Math.round((now - cached.at) / 1000) };
  }
  const data = await inflight;
  return { data, cacheAgeSec: 0 };
}

export function findSubnet(data: Overview, query: string | number): SubnetSnapshot | null {
  if (typeof query === "number" || /^\d+$/.test(String(query))) {
    return data.subnets.find((s) => s.netuid === Number(query)) ?? null;
  }
  const q = String(query).toLowerCase();
  return data.subnets.find((s) => s.name?.toLowerCase() === q) ?? null;
}

/** Single-subnet assessment enriched with validator concentration. */
export async function getRisk(query: string | number): Promise<RiskAssessment | null> {
  const { data } = await getOverview();
  const base = findSubnet(data, query);
  if (!base) return null;
  const s: SubnetSnapshot = { ...base, sources: [...base.sources] };
  try {
    const c = await fetchValidatorConcentration(s.netuid);
    s.validatorCount = c.validatorCount;
    s.topValidatorStakePct = c.top1Pct;
    s.top5ValidatorStakePct = c.top5Pct;
    if (s.registeredNeurons !== null) {
      s.minerCount = Math.max(0, s.registeredNeurons - c.validatorCount);
    }
  } catch {
    // Concentration stays null; named via reasons only if it matters.
  }
  const dereg = deregistrationContext(data.subnets).get(s.netuid) ?? null;
  const assessment = assess(s, dereg);
  assessment.trend = computeTrend(await loadHistory(), assessment, data.asOf);
  return assessment;
}

export async function getCompare(netuids?: number[]): Promise<RiskAssessment[]> {
  const { data } = await getOverview();
  // Assess against the full set so deregistration ranks are network-wide,
  // then filter to the requested subset.
  const ranked = assessAll(data.subnets);
  attachTrends(await loadHistory(), ranked, data.asOf);
  return netuids?.length
    ? ranked.filter((a) => netuids.includes(a.netuid))
    : ranked;
}
