# SubnetScope — PoC Report

Built 2026-12-24 for the 2026 Bittensor Global Hackathon, Track 2
(Developer Tools & Infrastructure, $3k pool; deadline 19 Jan 2027 23:59
UTC+8). Local build only: not registered, submitted, pushed, or deployed.

## What was built

TypeScript, MIT, zero API keys:

- `src/sources.ts` — live data layer (see sources below), merge with
  named-null degradation.
- `src/risk.ts` — rule-based risk engine, score 0–100, green < 25 /
  yellow < 50 / red ≥ 50, reason per point.
- `src/service.ts` — 5-min stale-while-revalidate cache; single-subnet
  enrichment with validator stake concentration.
- `src/tools.ts` + `src/mcp.ts` — MCP server (stdio), 4 tools:
  `subnet_overview`, `subnet_risk`, `compare_subnets`, `alerts_since`.
- `src/app.ts` + `src/server.ts` — status page, REST API, MCP over HTTP
  (stateless streamable HTTP), optional snapshot interval.
- `src/cli.ts` — overview / risk / compare / snapshot / alerts / notify-test.
- `src/store.ts` + `src/notify.ts` — JSON snapshot store, flag-change
  alerts, Telegram/Discord notifier (dry-run default).
- `vercel.json` + `api/index.ts` + `public/robots.txt` — deploy-ready,
  not deployed.
- `README.md`, `PITCH.md`, this report.

## Data sources (verified live from the build VM, 2026-12-24)

| Source | Verified | Provides |
|---|---|---|
| tao.com public Data API `api.tao.com/data/v1` | `/subnets/latest` 144 rows in ~3.8s, emissions ~3.7s, pools ~4.2s, validators per subnet ~4s; no key | price, market cap, pool TAO, volume, emission share + TAO/day splits, incentive burn, price changes, validator stake |
| TaoMarketCap internal API `api.taomarketcap.com/internal/v1/subnets?limit=200` | 144 rows in ~7.6s; no key | tempo, registered neurons, max UIDs/validators, registration burn, blocks since last step, activity cutoff, identity |
| Chain RPC `entrypoint-finney.opentensor.ai` | `system_chain` = "Bittensor", header block 0x9568b0 at probe time | block-height anchor |
| Taostats `api.taostats.io` | HTTP 410/401 without key; docs confirm key required (free tier exists) | **not used** — zero-key design |

Root subnet (netuid 0) is excluded from scoring: 143 tradeable subnets.
Cold overview fetch ~10.7s end-to-end via CLI; cache covers repeats.

## Live evidence (2026-12-24 ~16:30 WIB)

- CLI `compare`: **143 subnets — 49 green, 57 yellow, 37 red.**
- Top by emission share: SN51 lium.io 12.96% (green 0), SN64 Chutes 7.16%
  (green 0), SN4 Targon 5.97% (green 10), SN120 Affine 5.37% (green 10),
  SN8 Vanta 4.90% (green 0).
- Riskiest: SN143 glagolitic_initial_izhe, SN140 Honmono, SN16 bitads
  (all red 70); SN57 Roa, SN86 RacksDock (red 67).
- `GET /v1/subnets/64/risk`: Chutes green 0; 87 validators, 169 derived
  miners, top-1 validator 30.8% of stake, top-5 69.5%, tempo 360,
  registration cost 0.0005 TAO.
- `GET /health`: ok, block 9791684, subnetCount 143.
- Status page `GET /`: 200, 47 KB, flag counts match CLI.
- MCP HTTP `initialize` + `tools/list` (4 tools) OK; `tools/call
  subnet_risk {subnet: 51}` returned lium.io green 0 with live snapshot
  (price 0.1039 TAO, pool 179,981 TAO, 748.1 TAO/day emissions).
- `notify-test` with dummy Telegram env: dry-run, nothing sent.
- `snapshot`: flags recorded to `data/store.json`, 0 new alerts (first run).

## Tests

`npm test` — **11/11 pass**: 6 risk-engine unit, 3 recorded-live-fixture
integration (`fixtures/live-overview.json`, recorded live at block
9791682 via `npm run record-fixture`), 2 notifier (dry-run sends nothing).
`tsc --noEmit` clean. Secret-grep clean.

## Honest limits

- Heuristic flags over public data; not an audit, not financial advice.
- Validator concentration is per-subnet on demand; bulk compare ranks
  without it (documented in README).
- Miner count derived (neurons − validators), labeled.
- TaoMarketCap internal API is undocumented; failure degrades to named
  nulls + missing-data penalty, not a crash.
- Alert store is local JSON; ephemeral on serverless.
- Demo video not yet recorded — required for submission, still to do
  (script + screenshots ready, see improvement round).
- Not deployed; Vercel import is the one-step path (no env vars).

## Submission checklist (for parent/Lyso)

1. Push repo to GitHub agungvg (tap required).
2. Optional: deploy to Vercel for a live URL (tap required).
3. Record demo video per DEMO-SCRIPT.md (status page + detail + MCP walkthrough).
4. Register on HackQuest + submit Track 2 with repo, video, PITCH.md
   summary before 19 Jan 2027 23:59 UTC+8 (tap + account required).

## Improvement round (2026-12-24, v0.2.0)

1. **Trend/history** — store now keeps a snapshot time-series
   (`history`, capped 1000 points, deduped by data timestamp).
   Assessments carry `trend`: emission-share (pp), price, pool, neuron
   deltas vs the recorded point closest to 24h ago, flag/score then;
   `insufficient_history` honestly when no prior point exists.
   Surfaced in MCP overview/risk/compare, REST compare/risk/subnet,
   CLI compare/detail/overview, status page trend column, detail page.
   Seeded only from real data via `npm run seed-history`: committed
   live fixture point 2026-12-24T09:30:46Z (block 9791682) + live
   snapshot 09:38:43Z (block 9791722). No backfill invented.
2. **Deregistration distance** — corrected mechanism: on-chain the
   non-immune subnet with the lowest *moving* (EMA) alpha price is
   deregistered at the cap (subtensor `get_network_to_prune`), not the
   lowest-emission one. Sources give spot price, not EMA price or
   subnet age, so zone/rank use spot price as a labeled proxy and
   `immunity: null` is stated in every result. Zones: critical
   bottom-5 (+15), watch bottom-15 (+8), elevated bottom-30 (+3).
   Live 2026-12-24 ~09:39Z: 5 critical / 10 watch / 15 elevated /
   113 safe; bottom SN16 bitads (rank 143/143, 1.00x lowest, red 90
   with validator concentration), SN49/SN40/SN103/SN55 next.
   Distribution after deregistration scoring: 49 green / 56 yellow /
   38 red (was 49/57/37).
3. **Subnet detail** — status-page names link to `/subnet/{netuid}`
   detail page (all signals, reasons, deregistration, trend) and CLI
   `detail <netuid|name>` prints the same human-readable.
4. **Demo readiness** — `DEMO-SCRIPT.md` (2–3 min, exact commands/
   screens, recording checklist) and real PNG screenshots from the
   local status page over live data:
   `docs/screenshots/status-page.png`,
   `docs/screenshots/subnet-detail-sn64.png` (README screenshots
   section). Demo video itself still to record.
5. **Verification** — tests **17/17 pass** (added deregistration
   ranking/unknown, trend insufficient/deltas/null-handling, history
   persistence/dedupe), `tsc --noEmit` clean. Live smoke re-run:
   CLI `detail 64` (Chutes green 0, price rank 2/143, 98.11x lowest,
   trend vs fixture point), compare distribution above, REST
   `/health` v0.2.0 block 9791726, `/v1/subnets/16/risk` red 90 with
   critical deregistration reason, `/` 200, `/subnet/64` 200,
   MCP HTTP initialize + `subnet_risk` SN16 OK.

## Deployment (2026-12-24)

- **Live:** https://subnetscope-five.vercel.app (Vercel production,
  personal account agungvg; deployment `dpl_4QXALfUq7guaqhizag5hEBeNhT4s`
  READY; aliases subnetscope-five.vercel.app,
  subnetscope-agungvg.vercel.app)
- Verified live 2026-12-24 ~16:52 WIB: `GET /` 200 status page
  (62,489 bytes, flags rendered), `GET /health` 200
  (v0.2.0, block 9791792, 143 subnets), `GET /v1/subnets/64/risk`
  200 (Chutes green 0, deregistration safe rank 2/143, 98.13x lowest,
  trend honestly `insufficient_history` on serverless),
  `POST /mcp` initialize 200 (serverInfo subnetscope 0.2.0).
- README updated locally with live URL; not yet pushed.
