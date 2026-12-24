import type {
  DeregistrationRisk, RiskAssessment, RiskFlag, SubnetSnapshot,
} from "./types.js";

/**
 * Transparent rule-based risk engine. Score 0 (safest) .. 100 (riskiest);
 * flag green < 25, yellow < 50, red >= 50. Every point carries a reason.
 *
 * Signals, and why they matter on Bittensor:
 * - Missing core data: cannot verify health at all.
 * - Tiny emission share: miners/validators earn ~nothing.
 * - Deregistration distance: on-chain, the non-immune subnet with the
 *   lowest moving (EMA) alpha price is deregistered when a registration
 *   exceeds the subnet cap. We rank by spot price as a labeled proxy
 *   (EMA price and immunity/age are not provided by our sources).
 * - Thin dTAO pool: alpha price moves violently on small stake/unstake.
 * - Sharp price drops (24h / 1w): market exiting.
 * - Sell volume >> buy volume: sustained exit pressure.
 * - Few registered neurons: subnet is emptying out / not attracting miners.
 * - Validator stake concentration: one/few validators control weight-setting.
 * - Incentive burn near 100%: miners earn nothing, subnet is not producing.
 * - Epoch step stalled (blocks since last step >> tempo): chain-side stall.
 */
const DEREG_BASIS =
  "spot alpha price rank as proxy for on-chain moving (EMA) price; " +
  "immunity/age unknown (no source)";

/** Deregistration-distance signal for every subnet, from one overview. */
export function deregistrationContext(
  subnets: SubnetSnapshot[],
): Map<number, DeregistrationRisk> {
  const byPrice = subnets
    .filter((s) => s.priceTao !== null)
    .sort((a, b) => (b.priceTao ?? 0) - (a.priceTao ?? 0));
  const byEmission = subnets
    .filter((s) => s.emissionPercent !== null)
    .sort((a, b) => (b.emissionPercent ?? 0) - (a.emissionPercent ?? 0));
  const lowest = byPrice.length ? byPrice[byPrice.length - 1].priceTao : null;
  const out = new Map<number, DeregistrationRisk>();
  for (const s of subnets) {
    const priceIdx = byPrice.findIndex((x) => x.netuid === s.netuid);
    const emissionIdx = byEmission.findIndex((x) => x.netuid === s.netuid);
    const rankFromBottom = priceIdx === -1 ? null : byPrice.length - 1 - priceIdx;
    const multiple =
      s.priceTao !== null && lowest !== null && lowest > 0
        ? s.priceTao / lowest
        : null;
    let zone: DeregistrationRisk["zone"] = "unknown";
    if (rankFromBottom !== null) {
      if (rankFromBottom < 5) zone = "critical";
      else if (rankFromBottom < 15) zone = "watch";
      else if (rankFromBottom < 30) zone = "elevated";
      else zone = "safe";
    }
    const reason =
      rankFromBottom === null
        ? "deregistration distance unknown — no alpha price from any source"
        : `deregistration ${zone}: spot alpha price rank ${priceIdx + 1}/${byPrice.length} ` +
          `(${rankFromBottom} subnet(s) below, ${multiple?.toFixed(2)}x the lowest price); ` +
          `chain deregisters the lowest moving-price non-immune subnet — ` +
          `spot price is a proxy, immunity unknown`;
    out.set(s.netuid, {
      zone,
      priceRank: priceIdx === -1 ? null : priceIdx + 1,
      rankFromBottom,
      subnetCount: subnets.length,
      spotPriceTao: s.priceTao,
      lowestSpotPriceTao: lowest,
      multipleOfLowestPrice: multiple,
      emissionRank: emissionIdx === -1 ? null : emissionIdx + 1,
      emissionPercent: s.emissionPercent,
      immunity: null,
      basis: DEREG_BASIS,
      reason,
    });
  }
  return out;
}

export function assess(
  s: SubnetSnapshot,
  deregistration: DeregistrationRisk | null = null,
): RiskAssessment {
  let score = 0;
  const reasons: string[] = [];
  const add = (points: number, reason: string) => {
    score += points;
    reasons.push(`+${points} ${reason}`);
  };

  if (s.missing.length > 0) {
    add(Math.min(30, s.missing.length * 10),
      `missing core data (${s.missing.join(", ")}) — health cannot be fully verified`);
  }

  if (s.emissionPercent !== null) {
    if (s.emissionPercent < 0.05) {
      add(25, `emission share ${s.emissionPercent.toFixed(3)}% — near-zero earnings`);
    } else if (s.emissionPercent < 0.2) {
      add(12, `emission share ${s.emissionPercent.toFixed(3)}% — low earnings`);
    } else if (s.emissionPercent < 0.5) {
      add(5, `emission share ${s.emissionPercent.toFixed(3)}% — below median`);
    }
  }

  if (s.poolTao !== null) {
    if (s.poolTao < 1_000) add(25, `dTAO pool only ${Math.round(s.poolTao)} TAO — very thin liquidity, price gaps on exit`);
    else if (s.poolTao < 5_000) add(15, `dTAO pool ${Math.round(s.poolTao)} TAO — thin liquidity`);
    else if (s.poolTao < 20_000) add(5, `dTAO pool ${Math.round(s.poolTao)} TAO — modest liquidity`);
  }

  if (s.priceChange24hPct !== null) {
    if (s.priceChange24hPct < -20) add(20, `alpha price ${s.priceChange24hPct.toFixed(1)}% in 24h — sharp exit`);
    else if (s.priceChange24hPct < -10) add(10, `alpha price ${s.priceChange24hPct.toFixed(1)}% in 24h`);
  }
  if (s.priceChange1wPct !== null && s.priceChange1wPct < -40) {
    add(15, `alpha price ${s.priceChange1wPct.toFixed(1)}% in 1w — sustained decline`);
  }

  if (s.buyVolume24hTao !== null && s.sellVolume24hTao !== null &&
      s.sellVolume24hTao > 10 && s.sellVolume24hTao > 2 * Math.max(s.buyVolume24hTao, 0.01)) {
    add(10, `24h sell volume ${s.sellVolume24hTao.toFixed(1)} TAO is >2x buy volume ${s.buyVolume24hTao.toFixed(1)} TAO`);
  }

  if (s.registeredNeurons !== null) {
    if (s.registeredNeurons < 32) add(20, `only ${s.registeredNeurons} registered neurons — subnet is emptying out`);
    else if (s.registeredNeurons < 128) add(10, `${s.registeredNeurons} registered neurons — sparse miner/validator set`);
  }

  if (s.topValidatorStakePct !== null && s.topValidatorStakePct > 50) {
    add(20, `top validator holds ${s.topValidatorStakePct.toFixed(1)}% of subnet stake — weight-setting concentration`);
  } else if (s.top5ValidatorStakePct !== null && s.top5ValidatorStakePct > 80) {
    add(15, `top 5 validators hold ${s.top5ValidatorStakePct.toFixed(1)}% of subnet stake`);
  }

  if (s.incentiveBurnPercent !== null && s.incentiveBurnPercent > 90) {
    add(10, `incentive burn ${s.incentiveBurnPercent.toFixed(1)}% — miners earn almost nothing`);
  }

  if (s.blocksSinceLastStep !== null && s.tempo !== null && s.tempo > 0 &&
      s.blocksSinceLastStep > 2 * s.tempo) {
    add(15, `epoch step stalled: ${s.blocksSinceLastStep} blocks since last step (tempo ${s.tempo})`);
  }

  if (deregistration) {
    if (deregistration.zone === "critical") add(15, deregistration.reason);
    else if (deregistration.zone === "watch") add(8, deregistration.reason);
    else if (deregistration.zone === "elevated") add(3, deregistration.reason);
  }

  score = Math.min(100, score);
  const flag: RiskFlag = score >= 50 ? "red" : score >= 25 ? "yellow" : "green";
  if (reasons.length === 0) reasons.push("no risk signals triggered");
  return {
    netuid: s.netuid, name: s.name, flag, score, reasons,
    deregistration, trend: null, snapshot: s,
  };
}

export function assessAll(subnets: SubnetSnapshot[]): RiskAssessment[] {
  const dereg = deregistrationContext(subnets);
  return subnets
    .map((s) => assess(s, dereg.get(s.netuid) ?? null))
    .sort((a, b) => a.score - b.score || a.netuid - b.netuid);
}
