# SubnetScope — Demo Video Script (2–3 minutes)

Track 2 submission demo. Record screen + voiceover (or captions).
Everything below runs with zero API keys. Do a dry run first so the
5-minute cache is warm and no shot waits on the ~10s cold fetch.

## Setup (before recording)

```bash
npm install && npm run build
npm run seed-history        # real history: committed live fixture + live snapshot
PORT=8787 npm start         # status page + REST + MCP over HTTP
```

Open `http://localhost:8787` in a browser, terminal beside it.
Optional: an MCP client (e.g. Claude Desktop / any MCP host) configured
with `npm run mcp` for the agent shot.

## Script

**0:00–0:20 — Problem (status page, full view)**
> "Bittensor has 140-plus subnets competing for emissions and stake.
> The health data exists, but it's scattered across dashboards built
> for eyeballs. Developers and AI agents need a machine-readable
> answer to: is this subnet healthy this week? That's SubnetScope."

Show: status page header — subnet count, green/yellow/red counts,
data timestamp and block height (live data, honest cache age).

**0:20–0:50 — Flags, deregistration, trend (scroll the table)**
> "Every subnet gets a transparent risk score with a reason for every
> point — emission share, pool depth, price action, neuron count,
> validator concentration. Two columns matter most: deregistration
> distance — on-chain, the lowest moving-price non-immune subnet gets
> deregistered, so we rank spot price as a labeled proxy — and trend,
> computed only from recorded snapshots, never backfilled."

Show: scroll to red rows; point at a `critical` deregistration zone
and a trend cell. Note "insufficient history" appears honestly on a
fresh install until snapshots accumulate.

**0:50–1:20 — Subnet detail (click SN64 Chutes, then a red subnet)**
> "Click any subnet for the full picture: every signal, the reasons,
> deregistration distance with its basis and limits — immunity is
> unknown because no public source provides it, and we say so — and
> trend deltas for emission, price, pool, and neurons."

Show: `/subnet/64` detail page; then a bottom-price subnet detail
(e.g. the current rank-143 subnet) with `critical` zone.

**1:20–1:50 — Agent-native: MCP (terminal / MCP client)**
> "SubnetScope is MCP-first. An agent asks 'which subnets are red
> today and why?' and gets structured flags, reasons, deregistration
> zones, and trends it can act on — no scraping, no API key."

Show: MCP client calling `compare_subnets`, or terminal:
```bash
curl -s localhost:8787/v1/compare?netuids=51,64,16
npx tsx src/cli.ts detail 64
```

**1:50–2:20 — Alerts + honesty (terminal)**
> "Operators record snapshots and get Telegram or Discord alerts when
> a flag changes — dry-run by default. Fields no source provides are
> null and named, never fabricated. An agent allocating real TAO
> needs to know what is not known."

Show:
```bash
npx tsx src/cli.ts snapshot
npx tsx src/cli.ts alerts
```

**2:20–2:40 — Close (status page)**
> "SubnetScope: zero-key, MIT, self-hostable in one command — subnet
> health monitoring built for how Bittensor developers and agents
> actually work. Repo link in the submission."

## Recording checklist

- [ ] Cache warm (`curl localhost:8787/health` returns 200 quickly)
- [ ] `seed-history` run so trend cells show real deltas
- [ ] Browser zoom ~110%, terminal font readable at 1080p
- [ ] No API keys/tokens on screen (none are needed)
- [ ] Mention data timestamp is live; do not claim deployed URL unless deployed
- [ ] Export MP4, upload per HackQuest submission form, link in submission
