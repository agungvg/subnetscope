#!/usr/bin/env node
import { findSubnet, getCompare, getOverview, getRisk } from "./service.js";
import { alertsSince, loadHistory, recordSnapshot } from "./store.js";
import { assess, deregistrationContext } from "./risk.js";
import { computeTrend } from "./trend.js";
import { notifyAlerts } from "./notify.js";

const [cmd, arg] = process.argv.slice(2);
const print = (data: unknown) => console.log(JSON.stringify(data, null, 2));

switch (cmd) {
  case "overview": {
    const { data, cacheAgeSec } = await getOverview();
    if (arg) {
      const s = findSubnet(data, arg);
      if (!s) { console.error(`subnet ${arg} not found`); process.exit(1); }
      const dereg = deregistrationContext(data.subnets).get(s.netuid) ?? null;
      const trend = computeTrend(await loadHistory(), assess(s, dereg), data.asOf);
      print({ ...s, deregistration: dereg, trend });
    } else {
      print({
        asOf: data.asOf, cacheAgeSec, blockNumber: data.blockNumber,
        subnetCount: data.subnetCount,
        subnets: data.subnets.map((s) => ({
          netuid: s.netuid, name: s.name, priceTao: s.priceTao,
          poolTao: s.poolTao, emissionPercent: s.emissionPercent,
          emissionsPerDayTao: s.emissionsPerDayTao,
          registeredNeurons: s.registeredNeurons,
        })),
      });
    }
    break;
  }
  case "risk": {
    if (!arg) { console.error("usage: subnetscope risk <netuid|name>"); process.exit(1); }
    const risk = await getRisk(arg);
    if (!risk) { console.error(`subnet ${arg} not found`); process.exit(1); }
    print(risk);
    break;
  }
  case "compare": {
    const netuids = arg ? arg.split(",").map(Number).filter(Number.isFinite) : undefined;
    const ranked = await getCompare(netuids);
    print(ranked.map((a) => ({
      netuid: a.netuid, name: a.name, flag: a.flag, score: a.score,
      emissionPercent: a.snapshot.emissionPercent, poolTao: a.snapshot.poolTao,
      reasons: a.reasons,
      deregistration: a.deregistration && {
        zone: a.deregistration.zone,
        rankFromBottom: a.deregistration.rankFromBottom,
        multipleOfLowestPrice: a.deregistration.multipleOfLowestPrice,
      },
      trend: a.trend,
    })));
    break;
  }
  case "detail": {
    if (!arg) { console.error("usage: subnetscope detail <netuid|name>"); process.exit(1); }
    const risk = await getRisk(arg);
    if (!risk) { console.error(`subnet ${arg} not found`); process.exit(1); }
    const s = risk.snapshot;
    const d = risk.deregistration;
    const tr = risk.trend;
    const row = (k: string, v: unknown) =>
      console.log(`  ${k.padEnd(28)} ${v ?? "— (no source)"}`);
    console.log(`SN${risk.netuid} ${risk.name ?? ""} — ${risk.flag.toUpperCase()} ${risk.score}/100`);
    console.log("Signals:");
    row("alpha price (TAO)", s.priceTao);
    row("price change 24h / 1w %", s.priceChange24hPct === null ? null
      : `${s.priceChange24hPct.toFixed(2)} / ${s.priceChange1wPct?.toFixed(2) ?? "—"}`);
    row("market cap (TAO)", s.marketCapTao);
    row("dTAO pool (TAO)", s.poolTao);
    row("volume 24h buy/sell (TAO)", s.buyVolume24hTao === null ? null
      : `${s.buyVolume24hTao.toFixed(1)} / ${s.sellVolume24hTao?.toFixed(1) ?? "—"}`);
    row("emission share %", s.emissionPercent);
    row("emissions TAO/day", s.emissionsPerDayTao);
    row("miner/validator TAO/day", s.minerEmissionsPerDayTao === null ? null
      : `${s.minerEmissionsPerDayTao.toFixed(1)} / ${s.validatorEmissionsPerDayTao?.toFixed(1) ?? "—"}`);
    row("incentive burn %", s.incentiveBurnPercent);
    row("tempo", s.tempo);
    row("registered neurons", s.registeredNeurons);
    row("validators / miners (derived)", s.validatorCount === null ? null
      : `${s.validatorCount} / ${s.minerCount ?? "—"}`);
    row("top-1 / top-5 validator stake %", s.topValidatorStakePct === null ? null
      : `${s.topValidatorStakePct.toFixed(1)} / ${s.top5ValidatorStakePct?.toFixed(1) ?? "—"}`);
    row("registration cost (TAO)", s.registrationCostTao);
    row("blocks since last step", s.blocksSinceLastStep);
    row("missing fields", s.missing.length ? s.missing.join(", ") : "none");
    console.log("Reasons:");
    for (const r of risk.reasons) console.log(`  ${r}`);
    console.log("Deregistration distance:");
    if (d) {
      row("zone", d.zone);
      row("spot price rank", d.priceRank === null ? null : `${d.priceRank}/${d.subnetCount}`);
      row("subnets below (price)", d.rankFromBottom);
      row("multiple of lowest price", d.multipleOfLowestPrice?.toFixed(2));
      row("emission rank", d.emissionRank);
      row("basis", d.basis);
    } else console.log("  unknown");
    console.log("Trend:");
    if (tr?.status === "ok") {
      row("window", `${tr.previousAt} -> ${tr.currentAt} (${tr.windowHours?.toFixed(2)}h)`);
      row("flag / score from", `${tr.flagFrom} / ${tr.scoreFrom}`);
      row("emission delta (pp)", tr.deltas.emissionPercent?.abs);
      row("price delta %", tr.deltas.priceTao?.relPct?.toFixed(2));
      row("pool delta %", tr.deltas.poolTao?.relPct?.toFixed(2));
      row("neurons delta", tr.deltas.registeredNeurons?.abs);
    } else {
      console.log(`  ${tr?.note ?? "insufficient history"}`);
    }
    break;
  }
  case "snapshot": {
    const { data } = await getOverview();
    const alerts = await recordSnapshot(await getCompare(), {
      at: data.asOf, blockNumber: data.blockNumber,
    });
    print({ recorded: true, newAlerts: alerts, notify: await notifyAlerts(alerts) });
    break;
  }
  case "alerts": {
    print(await alertsSince(arg ?? "1970-01-01T00:00:00.000Z"));
    break;
  }
  case "notify-test": {
    const results = await notifyAlerts([{
      at: new Date().toISOString(), netuid: 1, name: "Apex",
      from: "green", to: "yellow", score: 30,
      reasons: ["+30 test alert (notify-test)"],
    }]);
    print({ dryRun: process.env.ALERTS_DRY_RUN !== "false", results });
    break;
  }
  default:
    console.log(`SubnetScope CLI
  overview [netuid]     all subnets, or one snapshot
  risk <netuid|name>    risk flag, score, reasons (incl. validator concentration)
  detail <netuid|name>  human-readable detail: all signals, deregistration, trend
  compare [1,8,64]      ranked safest-first
  snapshot              record flags, emit flag-change alerts
  alerts [since-iso]    recorded alerts
  notify-test           test Telegram/Discord notifier (dry-run default)`);
}
