import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { assessAll } from "../src/risk.js";
import type { Overview } from "../src/types.js";

const overview = JSON.parse(
  await readFile(new URL("../fixtures/live-overview.json", import.meta.url), "utf8"),
) as Overview;

test("recorded live fixture has real subnets with sources", () => {
  assert.ok(overview.subnetCount > 100, `subnetCount ${overview.subnetCount}`);
  assert.ok(overview.blockNumber && overview.blockNumber > 1_000_000);
  for (const s of overview.subnets) {
    assert.ok(s.sources.length > 0, `SN${s.netuid} has a source`);
    assert.notEqual(s.netuid, 0);
  }
});

test("every fixture subnet gets a flag; distribution is sane", () => {
  const ranked = assessAll(overview.subnets);
  assert.equal(ranked.length, overview.subnetCount);
  const flags = new Set(ranked.map((a) => a.flag));
  assert.ok(flags.has("green") && flags.has("red"), `flags ${[...flags]}`);
  for (const a of ranked) {
    assert.ok(a.score >= 0 && a.score <= 100);
    assert.ok(a.reasons.length > 0);
  }
});

test("top-emission subnet in fixture has real emission data", () => {
  const top = [...overview.subnets].sort(
    (a, b) => (b.emissionPercent ?? 0) - (a.emissionPercent ?? 0),
  )[0];
  assert.ok((top.emissionPercent ?? 0) > 1);
  assert.ok((top.emissionsPerDayTao ?? 0) > 0);
  assert.ok((top.poolTao ?? 0) > 0);
});
