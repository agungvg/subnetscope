import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assess } from "../src/risk.js";
import { computeTrend } from "../src/trend.js";
import { loadHistory, recordSnapshot } from "../src/store.js";
import type { HistoryPoint } from "../src/store.js";
import type { SubnetSnapshot } from "../src/types.js";

function snap(over: Partial<SubnetSnapshot> = {}): SubnetSnapshot {
  return {
    netuid: 64, name: "Chutes", priceTao: 0.02, priceChange24hPct: 0,
    priceChange1wPct: 0, marketCapTao: 100_000, poolTao: 50_000,
    volume24hTao: 1_000, buyVolume24hTao: 500, sellVolume24hTao: 500,
    emissionPercent: 7, emissionsPerDayTao: 400, minerEmissionsPerDayTao: 160,
    validatorEmissionsPerDayTao: 160, incentiveBurnPercent: 10, tempo: 360,
    registeredNeurons: 256, maxAllowedUids: 256, maxAllowedValidators: 128,
    registrationCostTao: 0.01, blocksSinceLastStep: 10, activityCutoff: 5000,
    validatorCount: null, minerCount: null, topValidatorStakePct: null,
    top5ValidatorStakePct: null, sources: ["test"], missing: [],
    ...over,
  };
}

function point(at: string, over: Partial<HistoryPoint["subnets"][string]> = {}): HistoryPoint {
  return {
    at, blockNumber: 1,
    subnets: {
      "64": {
        emissionPercent: 6, priceTao: 0.01, poolTao: 40_000,
        registeredNeurons: 240, flag: "yellow", score: 30, ...over,
      },
    },
  };
}

test("trend is insufficient_history with no prior point", () => {
  const tr = computeTrend([], assess(snap()), "2026-12-24T10:00:00.000Z");
  assert.equal(tr.status, "insufficient_history");
  assert.equal(tr.deltas.emissionPercent, null);
  assert.ok(tr.note.includes("insufficient history"));
  // A point at/after current time does not count as prior history.
  const same = computeTrend(
    [point("2026-12-24T10:00:00.000Z")], assess(snap()),
    "2026-12-24T10:00:00.000Z",
  );
  assert.equal(same.status, "insufficient_history");
});

test("trend computes deltas vs point closest to 24h ago", () => {
  const history = [
    point("2026-12-23T10:00:00.000Z"),
    point("2026-12-24T09:59:00.000Z", { emissionPercent: 5 }),
  ];
  const tr = computeTrend(history, assess(snap()), "2026-12-24T10:00:00.000Z");
  assert.equal(tr.status, "ok");
  assert.equal(tr.previousAt, "2026-12-23T10:00:00.000Z");
  assert.equal(tr.windowHours, 24);
  assert.equal(tr.flagFrom, "yellow");
  assert.equal(tr.scoreFrom, 30);
  assert.equal(tr.deltas.emissionPercent?.abs, 1);
  assert.ok(Math.abs((tr.deltas.priceTao?.relPct ?? 0) - 100) < 1e-9);
  assert.equal(tr.deltas.poolTao?.abs, 10_000);
  assert.equal(tr.deltas.registeredNeurons?.abs, 16);
});

test("trend delta is null when either side is null or base is zero", () => {
  const history = [point("2026-12-24T09:00:00.000Z", { poolTao: null, priceTao: 0 })];
  const tr = computeTrend(history, assess(snap()), "2026-12-24T10:00:00.000Z");
  assert.equal(tr.deltas.poolTao, null);
  assert.equal(tr.deltas.priceTao?.relPct, null);
});

test("recordSnapshot persists history points, dedupes same timestamp", async () => {
  const dir = await mkdtemp(join(tmpdir(), "subnetscope-test-"));
  process.env.SUBNETSCOPE_STORE = join(dir, "store.json");
  try {
    await recordSnapshot([assess(snap())], { at: "2026-12-24T09:00:00.000Z", blockNumber: 100 });
    await recordSnapshot([assess(snap({ poolTao: 51_000 }))], { at: "2026-12-24T09:00:00.000Z", blockNumber: 101 });
    await recordSnapshot([assess(snap())], { at: "2026-12-24T10:00:00.000Z", blockNumber: 200 });
    const history = await loadHistory();
    assert.equal(history.length, 2);
    assert.equal(history[0].blockNumber, 101);
    assert.equal(history[0].subnets["64"].poolTao, 51_000);
    assert.equal(history[1].at, "2026-12-24T10:00:00.000Z");
  } finally {
    delete process.env.SUBNETSCOPE_STORE;
  }
});
