export interface SubnetSnapshot {
  netuid: number;
  name: string | null;
  /** Alpha price in TAO. */
  priceTao: number | null;
  priceChange24hPct: number | null;
  priceChange1wPct: number | null;
  marketCapTao: number | null;
  /** TAO in the dTAO pool (liquidity). */
  poolTao: number | null;
  volume24hTao: number | null;
  buyVolume24hTao: number | null;
  sellVolume24hTao: number | null;
  /** Share of network TAO emission, percent. */
  emissionPercent: number | null;
  emissionsPerDayTao: number | null;
  minerEmissionsPerDayTao: number | null;
  validatorEmissionsPerDayTao: number | null;
  /** % of incentive burned instead of paid to miners. */
  incentiveBurnPercent: number | null;
  tempo: number | null;
  /** Registered neurons (miners + validators) on the subnet. */
  registeredNeurons: number | null;
  maxAllowedUids: number | null;
  maxAllowedValidators: number | null;
  /** Registration burn cost, TAO. */
  registrationCostTao: number | null;
  blocksSinceLastStep: number | null;
  activityCutoff: number | null;
  /** Filled only when validator detail is fetched for one subnet. */
  validatorCount: number | null;
  /** Derived: registeredNeurons - validatorCount, when both known. */
  minerCount: number | null;
  /** Top-1 / top-5 validator share of subnet stake, percent. */
  topValidatorStakePct: number | null;
  top5ValidatorStakePct: number | null;
  sources: string[];
  /** Fields no source provided; named, never fabricated. */
  missing: string[];
}

export type RiskFlag = "green" | "yellow" | "red";

/**
 * Distance to deregistration. On-chain rule (subtensor
 * `get_network_to_prune`): when a registration would exceed the subnet
 * cap, the non-immune subnet with the lowest *moving* (EMA) alpha price
 * is deregistered. Our sources provide spot alpha price and emission
 * share, not the EMA price or subnet age/immunity — so spot price rank
 * is a labeled proxy, and immunity is reported as unknown.
 */
export interface DeregistrationRisk {
  zone: "critical" | "watch" | "elevated" | "safe" | "unknown";
  /** 1 = highest spot alpha price. Null when price unknown. */
  priceRank: number | null;
  /** 0 = lowest spot alpha price (first in line, immunity aside). */
  rankFromBottom: number | null;
  subnetCount: number;
  spotPriceTao: number | null;
  lowestSpotPriceTao: number | null;
  /** spotPrice / lowestSpotPrice; 1 = at the bottom. */
  multipleOfLowestPrice: number | null;
  /** 1 = highest emission share. */
  emissionRank: number | null;
  emissionPercent: number | null;
  /** Always null: no source provides registration block / immunity. */
  immunity: null;
  basis: string;
  reason: string;
}

export interface TrendDelta {
  from: number;
  to: number;
  /** to - from, in the field's own units (pp for percents). */
  abs: number;
  /** Percent change vs `from`; null when from is 0. */
  relPct: number | null;
}

export interface SubnetTrend {
  status: "ok" | "insufficient_history";
  /** Recorded history points available for this subnet (incl. current). */
  historyPoints: number;
  previousAt: string | null;
  currentAt: string;
  windowHours: number | null;
  flagFrom: RiskFlag | null;
  scoreFrom: number | null;
  deltas: {
    emissionPercent: TrendDelta | null;
    priceTao: TrendDelta | null;
    poolTao: TrendDelta | null;
    registeredNeurons: TrendDelta | null;
  };
  note: string;
}

export interface RiskAssessment {
  netuid: number;
  name: string | null;
  flag: RiskFlag;
  /** 0 safest .. 100 riskiest. */
  score: number;
  reasons: string[];
  deregistration: DeregistrationRisk | null;
  trend: SubnetTrend | null;
  snapshot: SubnetSnapshot;
}

export interface Overview {
  asOf: string;
  blockNumber: number | null;
  subnetCount: number;
  subnets: SubnetSnapshot[];
}

export interface Alert {
  at: string;
  netuid: number;
  name: string | null;
  from: RiskFlag;
  to: RiskFlag;
  score: number;
  reasons: string[];
}
