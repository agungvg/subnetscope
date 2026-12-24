import { createServer } from "node:http";
import { handler } from "./app.js";
import { getCompare, getOverview } from "./service.js";
import { recordSnapshot } from "./store.js";
import { notifyAlerts } from "./notify.js";

const port = Number(process.env.PORT ?? 8787);
createServer(handler).listen(port, () => {
  console.log(`SubnetScope listening on http://localhost:${port}`);
});

// Pre-warm cache so the first request does not pay the cold fetch.
getOverview().catch((err) => console.error("pre-warm failed:", err.message));

// Optional periodic snapshot -> flag-change alerts (dry-run unless
// ALERTS_DRY_RUN=false). SNAPSHOT_INTERVAL_MIN=0 disables.
const intervalMin = Number(process.env.SNAPSHOT_INTERVAL_MIN ?? 0);
if (intervalMin > 0) {
  setInterval(async () => {
    try {
      const { data } = await getOverview();
      const alerts = await recordSnapshot(await getCompare(), {
        at: data.asOf, blockNumber: data.blockNumber,
      });
      if (alerts.length) console.log("alerts:", await notifyAlerts(alerts));
    } catch (err) {
      console.error("snapshot failed:", err instanceof Error ? err.message : err);
    }
  }, intervalMin * 60_000).unref();
}
