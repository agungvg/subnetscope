import { test } from "node:test";
import assert from "node:assert/strict";
import { notifyAlerts } from "../src/notify.js";
import type { Alert } from "../src/types.js";

const alert: Alert = {
  at: new Date().toISOString(), netuid: 1, name: "Apex",
  from: "green", to: "red", score: 70, reasons: ["+25 test"],
};

test("dry-run default sends nothing", async () => {
  process.env.TELEGRAM_BOT_TOKEN = "test-token";
  process.env.TELEGRAM_CHAT_ID = "123";
  delete process.env.ALERTS_DRY_RUN;
  let calls = 0;
  const fakeFetch = (async () => { calls++; return new Response("{}"); }) as typeof fetch;
  const results = await notifyAlerts([alert], fakeFetch);
  assert.equal(calls, 0);
  assert.deepEqual(results, [{ channel: "telegram", dryRun: true, sent: 1 }]);
});

test("no channels configured -> no results", async () => {
  delete process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.TELEGRAM_CHAT_ID;
  delete process.env.DISCORD_WEBHOOK_URL;
  assert.deepEqual(await notifyAlerts([alert]), []);
});
