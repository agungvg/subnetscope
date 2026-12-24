import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Alert, RiskAssessment, RiskFlag } from "./types.js";

/** One recorded overview, trimmed to the fields trends are computed on. */
export interface HistoryPoint {
  at: string;
  blockNumber: number | null;
  subnets: Record<string, {
    emissionPercent: number | null;
    priceTao: number | null;
    poolTao: number | null;
    registeredNeurons: number | null;
    flag: RiskFlag;
    score: number;
  }>;
}

export interface Store {
  lastFlags: Record<string, RiskFlag>;
  alerts: Alert[];
  history: HistoryPoint[];
}

/** ~14 days at a 20-min snapshot cadence; oldest points drop off. */
const MAX_HISTORY_POINTS = 1000;

const storePath = () => process.env.SUBNETSCOPE_STORE ?? "data/store.json";

export async function loadStore(): Promise<Store> {
  try {
    const raw = JSON.parse(await readFile(storePath(), "utf8")) as Partial<Store>;
    return {
      lastFlags: raw.lastFlags ?? {},
      alerts: raw.alerts ?? [],
      history: raw.history ?? [],
    };
  } catch {
    return { lastFlags: {}, alerts: [], history: [] };
  }
}

export async function saveStore(store: Store): Promise<void> {
  await mkdir(dirname(storePath()), { recursive: true });
  await writeFile(storePath(), JSON.stringify(store, null, 2));
}

export async function loadHistory(): Promise<HistoryPoint[]> {
  return (await loadStore()).history;
}

/**
 * Record assessments as a history point + flag-change alerts vs the
 * previous snapshot. `at`/`blockNumber` should come from the overview
 * the assessments were computed from, so trends use data time, not
 * wall-clock write time. A point with an identical `at` replaces the
 * existing one instead of duplicating it.
 */
export async function recordSnapshot(
  assessments: RiskAssessment[],
  meta: { at?: string; blockNumber?: number | null } = {},
): Promise<Alert[]> {
  const store = await loadStore();
  const at = meta.at ?? new Date().toISOString();
  const fresh: Alert[] = [];
  const point: HistoryPoint = { at, blockNumber: meta.blockNumber ?? null, subnets: {} };
  for (const a of assessments) {
    const prev = store.lastFlags[String(a.netuid)];
    if (prev && prev !== a.flag) {
      fresh.push({
        at, netuid: a.netuid, name: a.name,
        from: prev, to: a.flag, score: a.score, reasons: a.reasons,
      });
    }
    store.lastFlags[String(a.netuid)] = a.flag;
    point.subnets[String(a.netuid)] = {
      emissionPercent: a.snapshot.emissionPercent,
      priceTao: a.snapshot.priceTao,
      poolTao: a.snapshot.poolTao,
      registeredNeurons: a.snapshot.registeredNeurons,
      flag: a.flag,
      score: a.score,
    };
  }
  store.alerts.push(...fresh);
  store.history = store.history.filter((p) => p.at !== at);
  store.history.push(point);
  store.history.sort((a, b) => a.at.localeCompare(b.at));
  if (store.history.length > MAX_HISTORY_POINTS) {
    store.history = store.history.slice(-MAX_HISTORY_POINTS);
  }
  await saveStore(store);
  return fresh;
}

export async function alertsSince(sinceIso: string): Promise<Alert[]> {
  const store = await loadStore();
  return store.alerts.filter((a) => a.at >= sinceIso);
}
