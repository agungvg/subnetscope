# SubnetScope — Pitch

**Track 2: Developer Tools & Infrastructure**
Builder: Agung Premana (GitHub: agungvg), solo, Indonesia.

## Problem

Bittensor now has 140+ subnets competing for emissions, stake, miners, and
validators. The data to judge subnet health exists — emissions, dTAO pool
liquidity, neuron counts, validator concentration, price action — but it is
scattered across dashboards built for humans to eyeball. Developers building
miners, validators, staking tools, and especially AI agents that allocate
capital or pick subnets to work on have no structured, machine-readable
health signal. They either scrape dashboards, pay for API keys, or guess.
Meanwhile the failure modes are real and quiet: subnets slide into the
deregistration-risk emission zone, pools thin out until exits gap the
price, validator stake concentrates into one weight-setter, miners stop
earning when incentive burn approaches 100%.

## Solution

SubnetScope is a zero-key monitoring layer over live Bittensor data:

- **Risk engine**: transparent rules scoring every subnet 0–100 with
  green/yellow/red flags and a human-readable reason for every point —
  emission share, pool depth, price drops, sell pressure, neuron count,
  validator concentration, incentive burn, stalled epochs, missing data.
- **Deregistration distance**: on-chain, the lowest moving-price
  non-immune subnet is deregistered at the cap; SubnetScope ranks spot
  price as a labeled proxy (critical/watch/elevated/safe zones, subnets
  below, multiple of lowest price) and states plainly that immunity is
  unknown — the existential subnet risk, made explicit.
- **Trend/history**: recorded snapshot time-series with emission/price/
  pool/neuron deltas vs the point closest to 24h ago; insufficient
  history is reported honestly, never backfilled.
- **MCP server** (stdio + HTTP): `subnet_overview`, `subnet_risk`,
  `compare_subnets`, `alerts_since` — an agent can ask "which subnets are
  red today and why?" and act on structured data.
- **REST API + status page** for dashboards and humans, with honest data
  timestamps and cache age.
- **CLI + flag-change alerts** (Telegram/Discord, dry-run by default) so a
  miner/validator operator hears about a subnet turning red before their
  earnings do.

Everything runs on public, no-key data sources (tao.com Data API,
TaoMarketCap, public chain RPC). Fields no source provides are returned as
`null` and named — never fabricated. That honesty is a feature: an agent
allocating real TAO needs to know what is *not* known.

## Market

Every subnet team (140+), every validator/miner operator choosing where to
run hardware, every staking product and agent framework integrating
Bittensor. Monitoring/analytics is a named Track 2 category because the
ecosystem feels this gap daily. SubnetScope is the agent-native version:
MCP-first, API-first, self-hostable in one command, MIT.

## Why Bittensor

SubnetScope only makes sense because Bittensor is an open marketplace of
subnets with public, on-chain health signals and real economic consequences
(deregistration, emissions, dTAO liquidity). It turns that openness into an
operational tool — and it is built the way Bittensor builders now work:
TypeScript, MCP, agents as first-class consumers.

## What's built (hackathon prototype)

Working today, verified against live chain data: all 143 subnets scored
(49 green / 56 yellow / 38 red on 2026-12-24 after deregistration
scoring), deregistration zones (5 critical / 10 watch / 15 elevated /
113 safe), trend deltas from seeded real history, subnet detail pages,
MCP tools answering over stdio and HTTP, REST + status page, CLI,
snapshot alerts, 17/17 tests (unit + recorded-live-fixture integration),
real screenshots, demo script, deploy-ready for Vercel.
The builder's pattern is ship-first: previous shipped grant work includes
AgentMix (Nym Squad League grantee), a live Bifrost vToken risk MCP, an
IoTeX agent-identity PoC on testnet, and XRPL agent payments — SubnetScope
applies the same proven risk-monitoring pattern to Bittensor.

## Roadmap

1. **Longer history**: hosted snapshot collection for 7d/30d trend
   windows and flag *trajectories*, not just states (local history and
   24h-target deltas already ship).
2. **Miner/validator views**: per-hotkey health, immunity-aware
   deregistration countdowns (needs subnet age from chain state),
   registration-cost alerts.
3. **Agent integrations**: example agent that rebalances stake / picks
   mining subnets from SubnetScope flags; framework recipes.
4. **Hosted public endpoint** with SLA-grade caching, plus optional
   Taostats-key enrichment for users who have one.
5. **Subnet-owner reports**: weekly health digest owners can share with
   their communities.

## Ask

Track 2 prize recognition and feedback from subnet teams. SubnetScope
stays MIT and self-hostable; sustainability comes from a hosted tier for
teams that want managed alerts/history, not from locking up the core.
