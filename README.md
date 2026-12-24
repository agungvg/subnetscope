# SubnetScope

Subnet health & risk monitoring for [Bittensor](https://bittensor.com):
an MCP server, REST API, status page, and CLI over one shared data layer,
giving developers and AI agents a machine-readable answer to
"is this subnet healthy this week?" — green/yellow/red flags with reasons,
not a screenshot of a dashboard.

Built for the 2026 Bittensor Global Hackathon, Track 2 (Developer Tools &
Infrastructure). Read-only. No custody, no signing, **no API key required**.

**Live demo:** https://subnetscope-five.vercel.app (status page, REST API,
and MCP over HTTP at `POST /mcp`)

## Data sources (verified live, 2026-12-24)

| Source | Provides | Key? |
|---|---|---|
| tao.com public Data API (`api.tao.com/data/v1`) | All-subnet snapshots: alpha price, market cap, dTAO pool, 24h volume; emissions (share %, TAO/day split miner/validator/owner, incentive burn); pool price changes 1h/24h/3d/1w; per-subnet validator stake | No |
| TaoMarketCap internal API (`api.taomarketcap.com/internal/v1`) | Chain parameters: tempo, registered neurons, max UIDs/validators, registration burn, blocks since last epoch step, activity cutoff, subnet identity | No |
| Bittensor chain RPC (`entrypoint-finney.opentensor.ai`) | Block-height sanity anchor | No |

Taostats (`api.taostats.io`) requires an API key (a free tier exists), so it
is deliberately **not** a dependency: SubnetScope runs with zero keys.
TaoMarketCap's API is undocumented/internal and may change — every field
taken from it is optional in the merge, so losing it degrades those fields
to `null` (named in `missing`) instead of breaking the service. Fields no
source provides stay `null`, never fabricated. Override endpoints with
`TAO_API` / `TMC_API` / `BITTENSOR_RPC`.

Cold fetch of all 143 subnets takes ~8–15s (three parallel calls); a
5-minute stale-while-revalidate cache covers repeat requests, and the
status page always shows the data timestamp and cache age.

## Risk engine

Transparent rules, score 0 (safest) – 100 (riskiest), flag green < 25,
yellow < 50, red ≥ 50. Every point carries a human-readable reason.
Signals: missing core data, tiny emission share, thin dTAO pool, sharp
24h/1w alpha price drops, sell volume ≫ buy volume, few registered
neurons, validator stake concentration (top-1 > 50% / top-5 > 80%),
incentive burn > 90%, stalled epoch step, and deregistration distance
(below). See `src/risk.ts`.

### Deregistration distance

On-chain, when a registration would exceed the subnet cap, the
non-immune subnet with the lowest *moving* (EMA) alpha price is
deregistered. Our sources provide spot alpha price and emission share,
not the EMA price or subnet age/immunity — so SubnetScope ranks spot
price as a **labeled proxy**: zone `critical` (bottom 5 by spot price,
+15), `watch` (bottom 15, +8), `elevated` (bottom 30, +3), `safe`,
or `unknown` (no price). Every assessment carries `deregistration`
with price rank, subnets below, multiple of the lowest price, emission
rank, `immunity: null`, and the basis string. Immunity is never guessed.

### Trend / history

`snapshot` records each overview into a local history time-series
(`data/store.json`, capped at 1000 points). Assessments then carry a
`trend`: emission-share (pp), alpha price, pool, and registered-neuron
deltas vs the recorded point closest to 24h ago, plus flag/score then.
History is only ever recorded from real live snapshots — never
backfilled. With no prior point, trend is honestly
`insufficient_history`. Seed a real baseline (committed live fixture +
fresh live snapshot) with:

```bash
npm run seed-history
```

## Quick start

```bash
npm install
npm run build
npm test

npx tsx src/cli.ts overview          # all 143 subnets, live
npx tsx src/cli.ts risk 64           # SN64 Chutes: flag, score, reasons
npx tsx src/cli.ts detail 64         # human-readable: all signals, deregistration, trend
npx tsx src/cli.ts compare 1,8,64    # ranked safest-first
npx tsx src/cli.ts snapshot          # record flags (alerts on change)
npx tsx src/cli.ts alerts            # recorded flag-change alerts
```

## MCP server (stdio)

```bash
npm run mcp
```

| Tool | Args | Returns |
|---|---|---|
| `subnet_overview` | `netuid?` | Live snapshot(s); single-subnet adds deregistration + trend |
| `subnet_risk` | `subnet` (netuid or name) | Flag, score, reasons, deregistration, trend, snapshot incl. validator concentration |
| `compare_subnets` | `netuids?` | Assessments ranked safest-first, with deregistration zone + trend deltas |
| `alerts_since` | `since` (ISO) | Recorded risk-flag change alerts |

```json
{
  "mcpServers": {
    "subnetscope": {
      "command": "npx",
      "args": ["tsx", "/path/to/subnetscope/src/mcp.ts"]
    }
  }
}
```

## Hosted endpoint: status page + REST + MCP over HTTP

```bash
npm run build && npm start   # PORT env, default 8787
```

- `GET /` — status page: all subnets, flags, deregistration zone, trend, reasons, data timestamp
- `GET /subnet/{netuid}` — detail page: all signals, reasons, deregistration distance, trend
- `GET /health` — version, data age, block, subnet count
- `GET /v1/subnets`, `GET /v1/subnets/{netuid}`, `GET /v1/subnets/{netuid}/risk`
- `GET /v1/compare?netuids=1,8,64`
- `GET /v1/alerts?since=<ISO>`
- `POST /mcp` — MCP streamable HTTP (stateless), same 4 tools

Deploy-ready for Vercel (`vercel.json` + `api/index.ts`, no env vars
needed): import the repo and deploy. Note: serverless cold starts pay the
~8–15s upstream fetch once per cache window, and the alert store under
`data/` is ephemeral on serverless — run the Node server for durable alerts.

## Alerts

`snapshot` (CLI) or `SNAPSHOT_INTERVAL_MIN` (server) records flags and
emits flag-change alerts to Telegram (`TELEGRAM_BOT_TOKEN` +
`TELEGRAM_CHAT_ID`) and/or Discord (`DISCORD_WEBHOOK_URL`).
**Dry-run by default** — real sends only with `ALERTS_DRY_RUN=false`.
`notify-test` verifies wiring without sending.

## Screenshots

Real screenshots from the local status page over live data
(2026-12-24), not mockups:

![Status page](docs/screenshots/status-page.png)

![SN64 Chutes detail](docs/screenshots/subnet-detail-sn64.png)

![Mobile status page](docs/screenshots/mobile-status-page.png)

## Demo walkthrough

Full 2–3 minute recording script: [DEMO-SCRIPT.md](DEMO-SCRIPT.md).

1. `npm run seed-history`, then `npm run serve`, open
   `http://localhost:8787` — 143 subnets ranked with flags,
   deregistration zones, and trend deltas.
2. Click a subnet (or `npx tsx src/cli.ts detail 64`) — all signals,
   reasons, deregistration distance, trend.
3. `curl localhost:8787/v1/subnets/64/risk` — Chutes: green, validator
   concentration included (87 validators, top-1 ≈ 31% of stake at build time).
4. Point an MCP client at `npm run mcp` and ask "which subnets are red
   today and why?" — the agent calls `compare_subnets` and answers from
   structured reasons.

## Honest limits

- Risk flags are heuristics over public market/chain data, not a security
  audit and not financial advice. A green subnet can still fail; a red one
  can recover.
- Validator concentration is fetched per-subnet on demand (one extra API
  call), so bulk `compare` ranks without it; single-subnet `risk` includes it.
- Miner count is derived (registered neurons − validators) and labeled as such.
- TaoMarketCap internal API may change or rate-limit; degradation is to
  named `null`s, and the risk engine penalizes missing data explicitly.
- Alert/trend history is a local JSON store, not a database; trend
  windows are only as long as recorded history (seeded baseline is the
  committed live fixture, then real snapshots as they accumulate).
- Deregistration zone uses spot alpha price rank as a proxy for the
  on-chain moving (EMA) price, and immunity/age is unknown — a
  `critical` subnet inside its immunity period cannot be deregistered
  yet, and SubnetScope cannot tell. The basis is stated in every result.

## License

MIT
