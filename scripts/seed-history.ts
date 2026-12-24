/**
 * Seed trend history from real recorded data only:
 * 1. the committed live fixture (fixtures/live-overview.json, recorded
 *    from the live APIs at its `asOf` time), then
 * 2. a fresh live snapshot taken now.
 * No backfill is invented; trends between the two points are real
 * deltas over the actual elapsed window.
 */
import { readFile } from "node:fs/promises";
import { assessAll } from "../src/risk.js";
import { getCompare, getOverview } from "../src/service.js";
import { loadStore, recordSnapshot, saveStore } from "../src/store.js";
import type { Overview } from "../src/types.js";

const fixture = JSON.parse(
  await readFile(new URL("../fixtures/live-overview.json", import.meta.url), "utf8"),
) as Overview;

const store = await loadStore();
if (!store.history.some((p) => p.at === fixture.asOf)) {
  const point = {
    at: fixture.asOf,
    blockNumber: fixture.blockNumber,
    subnets: Object.fromEntries(
      assessAll(fixture.subnets).map((a) => [String(a.netuid), {
        emissionPercent: a.snapshot.emissionPercent,
        priceTao: a.snapshot.priceTao,
        poolTao: a.snapshot.poolTao,
        registeredNeurons: a.snapshot.registeredNeurons,
        flag: a.flag,
        score: a.score,
      }]),
    ),
  };
  store.history.push(point);
  store.history.sort((a, b) => a.at.localeCompare(b.at));
  await saveStore(store);
  console.log(`seeded fixture history point at ${fixture.asOf} (block ${fixture.blockNumber})`);
} else {
  console.log(`fixture history point at ${fixture.asOf} already present`);
}

const { data } = await getOverview(true);
const alerts = await recordSnapshot(await getCompare(), {
  at: data.asOf, blockNumber: data.blockNumber,
});
const after = await loadStore();
console.log(
  `recorded live snapshot at ${data.asOf} (block ${data.blockNumber}); ` +
  `history points: ${after.history.length}; new alerts: ${alerts.length}`,
);
