import { test } from "node:test";
import assert from "node:assert/strict";
import { assess, assessAll, deregistrationContext } from "../src/risk.js";
import type { SubnetSnapshot } from "../src/types.js";

function snap(over: Partial<SubnetSnapshot> = {}): SubnetSnapshot {
  return {
    netuid: 1, name: "Test", priceTao: 0.01, priceChange24hPct: 0,
    priceChange1wPct: 0, marketCapTao: 100_000, poolTao: 50_000,
    volume24hTao: 1_000, buyVolume24hTao: 500, sellVolume24hTao: 500,
    emissionPercent: 2, emissionsPerDayTao: 100, minerEmissionsPerDayTao: 40,
    validatorEmissionsPerDayTao: 40, incentiveBurnPercent: 10, tempo: 100,
    registeredNeurons: 256, maxAllowedUids: 256, maxAllowedValidators: 128,
    registrationCostTao: 0.01, blocksSinceLastStep: 10, activityCutoff: 5000,
    validatorCount: null, minerCount: null, topValidatorStakePct: null,
    top5ValidatorStakePct: null, sources: ["test"], missing: [],
    ...over,
  };
}

test("healthy subnet is green 0", () => {
  const a = assess(snap());
  assert.equal(a.flag, "green");
  assert.equal(a.score, 0);
});

test("tiny emission + thin pool + empty subnet is red", () => {
  const a = assess(snap({ emissionPercent: 0.01, poolTao: 100, registeredNeurons: 8 }));
  assert.equal(a.flag, "red");
  assert.ok(a.score >= 50);
  assert.ok(a.reasons.some((r) => r.includes("near-zero earnings")));
});

test("missing core data is penalized and named", () => {
  const a = assess(snap({ missing: ["priceTao", "poolTao", "emissionPercent"] }));
  assert.ok(a.score >= 25);
  assert.ok(a.reasons[0].includes("priceTao"));
});

test("validator concentration triggers", () => {
  const a = assess(snap({ topValidatorStakePct: 61 }));
  assert.equal(a.score, 20);
  assert.ok(a.reasons[0].includes("top validator"));
});

test("stalled epoch step triggers", () => {
  const a = assess(snap({ blocksSinceLastStep: 500, tempo: 100 }));
  assert.equal(a.score, 15);
});

test("score caps at 100", () => {
  const a = assess(snap({
    emissionPercent: 0.001, poolTao: 10, registeredNeurons: 1,
    priceChange24hPct: -80, priceChange1wPct: -90,
    incentiveBurnPercent: 99, topValidatorStakePct: 90,
    missing: ["a", "b", "c"],
  }));
  assert.equal(a.score, 100);
  assert.equal(a.flag, "red");
});

test("deregistration distance ranks by spot price, bottom is critical", () => {
  const subnets = Array.from({ length: 40 }, (_, i) =>
    snap({ netuid: i + 1, priceTao: 0.001 * (i + 1), emissionPercent: 1 }));
  const ctx = deregistrationContext(subnets);
  const bottom = ctx.get(1)!;
  assert.equal(bottom.zone, "critical");
  assert.equal(bottom.rankFromBottom, 0);
  assert.equal(bottom.priceRank, 40);
  assert.equal(bottom.multipleOfLowestPrice, 1);
  assert.equal(bottom.immunity, null);
  assert.ok(bottom.basis.includes("proxy"));
  assert.equal(ctx.get(40)!.zone, "safe");
  assert.equal(ctx.get(40)!.rankFromBottom, 39);
  // Critical zone adds points with an explicit reason.
  const a = assess(subnets[0], bottom);
  assert.ok(a.score >= 15);
  assert.ok(a.reasons.some((r) => r.includes("deregistration critical")));
  assert.equal(a.deregistration?.zone, "critical");
});

test("deregistration unknown when price missing; assessAll attaches it", () => {
  const ctx = deregistrationContext([snap({ priceTao: null })]);
  assert.equal(ctx.get(1)!.zone, "unknown");
  assert.equal(ctx.get(1)!.rankFromBottom, null);
  const ranked = assessAll([snap(), snap({ netuid: 2, priceTao: 0.0001 })]);
  assert.ok(ranked.every((a) => a.deregistration !== null));
  assert.equal(ranked.find((a) => a.netuid === 2)!.deregistration!.zone, "critical");
});
