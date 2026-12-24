import { writeFile } from "node:fs/promises";
import { fetchOverview } from "../src/sources.js";
const overview = await fetchOverview();
await writeFile("fixtures/live-overview.json", JSON.stringify(overview, null, 2));
console.log(`recorded ${overview.subnetCount} subnets at block ${overview.blockNumber}`);
