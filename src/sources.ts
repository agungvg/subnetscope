import type { Overview, SubnetSnapshot } from "./types.js";

/**
 * Live data sources (verified from the build VM on 2026-12-24):
 *
 * 1. tao.com public Data API — https://api.tao.com/data/v1 — no API key.
 *    /subnets/latest, /subnet-emissions/latest, /subnet-pools/latest,
 *    /subnets/{netuid}/validators/latest. Documented at docs.tao.com.
 * 2. TaoMarketCap internal API — https://api.taomarketcap.com/internal/v1
 *    — no API key. /subnets?limit=200 gives chain parameters tao.com does
 *    not expose (tempo, registered neurons, registration burn, epoch step).
 *    "Internal" means undocumented and may change; every field taken from it
 *    is optional in the merge, so losing it degrades to nulls, not errors.
 * 3. Bittensor chain RPC — https://entrypoint-finney.opentensor.ai —
 *    public endpoint, used only as a block-height sanity anchor.
 *
 * Taostats (api.taostats.io) requires an API key (free tier exists) and is
 * therefore NOT used: SubnetScope works with zero keys. Fields no source
 * provides stay null and are named in `missing` — never fabricated.
 */

const TAO_API = process.env.TAO_API ?? "https://api.tao.com/data/v1";
const TMC_API = process.env.TMC_API ?? "https://api.taomarketcap.com/internal/v1";
const CHAIN_RPC = process.env.BITTENSOR_RPC ?? "https://entrypoint-finney.opentensor.ai";

async function getJson(url: string, timeoutMs = 30_000): Promise<any> {
  const res = await fetch(url, {
    headers: { "user-agent": "subnetscope/0.1.0", accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`GET ${url} -> HTTP ${res.status}`);
  return res.json();
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};
const raoToTao = (v: unknown): number | null => {
  const n = num(v);
  return n === null ? null : n / 1e9;
};

function emptySnapshot(netuid: number): SubnetSnapshot {
  return {
    netuid, name: null, priceTao: null, priceChange24hPct: null,
    priceChange1wPct: null, marketCapTao: null, poolTao: null,
    volume24hTao: null, buyVolume24hTao: null, sellVolume24hTao: null,
    emissionPercent: null, emissionsPerDayTao: null,
    minerEmissionsPerDayTao: null, validatorEmissionsPerDayTao: null,
    incentiveBurnPercent: null, tempo: null, registeredNeurons: null,
    maxAllowedUids: null, maxAllowedValidators: null,
    registrationCostTao: null, blocksSinceLastStep: null,
    activityCutoff: null, validatorCount: null, minerCount: null,
    topValidatorStakePct: null, top5ValidatorStakePct: null,
    sources: [], missing: [],
  };
}

const CORE_FIELDS: (keyof SubnetSnapshot)[] = [
  "priceTao", "poolTao", "emissionPercent", "emissionsPerDayTao",
  "tempo", "registeredNeurons", "registrationCostTao",
];

function finalize(s: SubnetSnapshot): SubnetSnapshot {
  s.missing = CORE_FIELDS.filter((f) => s[f] === null) as string[];
  if (s.registeredNeurons !== null && s.validatorCount !== null) {
    s.minerCount = Math.max(0, s.registeredNeurons - s.validatorCount);
  }
  return s;
}

export async function fetchOverview(): Promise<Overview> {
  const [subnets, emissions, pools, tmc] = await Promise.all([
    getJson(`${TAO_API}/subnets/latest`),
    getJson(`${TAO_API}/subnet-emissions/latest`),
    getJson(`${TAO_API}/subnet-pools/latest`),
    getJson(`${TMC_API}/subnets?limit=200`).catch(() => null),
  ]);

  const byNetuid = new Map<number, SubnetSnapshot>();
  const get = (netuid: number) => {
    let s = byNetuid.get(netuid);
    if (!s) { s = emptySnapshot(netuid); byNetuid.set(netuid, s); }
    return s;
  };

  for (const row of subnets?._embedded?.subnets ?? []) {
    const s = get(row.netuid);
    s.name = row.name ?? s.name;
    s.priceTao = num(row.price_tao);
    s.marketCapTao = num(row.market_cap_tao);
    s.poolTao = num(row.tao_in_tao);
    s.volume24hTao = num(row.volume_24h_tao);
    s.buyVolume24hTao = num(row.buy_volume_24h_tao);
    s.sellVolume24hTao = num(row.sell_volume_24h_tao);
    if (!s.sources.includes("tao.com")) s.sources.push("tao.com");
  }
  for (const row of emissions?._embedded?.subnet_emissions ?? []) {
    const s = get(row.netuid);
    s.emissionPercent = num(row.emission_percent);
    s.emissionsPerDayTao = num(row.emissions_per_day_tao);
    s.minerEmissionsPerDayTao = num(row.miner_emissions_per_day_tao);
    s.validatorEmissionsPerDayTao = num(row.validator_emissions_per_day_tao);
    s.incentiveBurnPercent = num(row.incentive_burn_percent);
  }
  for (const row of pools?._embedded?.subnet_pools ?? []) {
    const s = get(row.netuid);
    s.name = s.name ?? row.name ?? null;
    s.priceChange24hPct = num(row.price_change_percent_24h);
    s.priceChange1wPct = num(row.price_change_percent_1w);
  }
  for (const row of tmc?.results ?? []) {
    const snap = row.latest_snapshot ?? row;
    const s = get(row.netuid ?? snap.netuid);
    s.name = s.name ?? snap.subnet_identities_v3?.subnetName ?? null;
    s.tempo = num(snap.tempo);
    s.registeredNeurons = num(snap.subnetwork_n);
    s.maxAllowedUids = num(snap.max_allowed_uids);
    s.maxAllowedValidators = num(snap.max_allowed_validators);
    s.registrationCostTao = raoToTao(snap.burn);
    s.blocksSinceLastStep = num(snap.blocks_since_last_step);
    s.activityCutoff = num(snap.activity_cutoff);
    if (!s.sources.includes("taomarketcap")) s.sources.push("taomarketcap");
  }

  const list = [...byNetuid.values()]
    .filter((s) => s.netuid !== 0) // root subnet is not a tradeable subnet
    .sort((a, b) => a.netuid - b.netuid)
    .map(finalize);

  return {
    asOf: new Date().toISOString(),
    blockNumber: num(subnets?.as_of_block) ?? num(emissions?.as_of_block),
    subnetCount: list.length,
    subnets: list,
  };
}

/** Validator stake concentration for one subnet (tao.com, no key). */
export async function fetchValidatorConcentration(
  netuid: number,
): Promise<{ validatorCount: number; top1Pct: number | null; top5Pct: number | null }> {
  const data = await getJson(`${TAO_API}/subnets/${netuid}/validators/latest`);
  const rows: any[] = data?._embedded?.validators ?? [];
  const stakes = rows
    .map((r) => num(r.stake_alpha) ?? num(r.total_hotkey_alpha) ?? 0)
    .sort((a, b) => b - a);
  const total = stakes.reduce((a, b) => a + b, 0);
  const pct = (n: number) =>
    total > 0 ? (stakes.slice(0, n).reduce((a, b) => a + b, 0) / total) * 100 : null;
  return { validatorCount: rows.length, top1Pct: pct(1), top5Pct: pct(5) };
}

/** Block height from the public chain RPC; null if unreachable. */
export async function fetchChainBlock(): Promise<number | null> {
  try {
    const res = await fetch(CHAIN_RPC, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "chain_getHeader", params: [] }),
      signal: AbortSignal.timeout(15_000),
    });
    const data: any = await res.json();
    const n = data?.result?.number;
    return typeof n === "string" ? parseInt(n, 16) : null;
  } catch {
    return null;
  }
}
