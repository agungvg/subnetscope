import type { IncomingMessage, ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { buildMcpServer } from "./tools.js";
import { findSubnet, getCompare, getOverview, getRisk } from "./service.js";
import { alertsSince, loadHistory } from "./store.js";
import { assess, deregistrationContext } from "./risk.js";
import { computeTrend } from "./trend.js";
import type { RiskAssessment } from "./types.js";

function sendJson(res: ServerResponse, status: number, data: unknown): void {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(body) });
  res.end(body);
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : undefined;
}

const esc = (v: unknown) =>
  String(v ?? "—").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const fmt = (v: number | null, digits = 2) =>
  v === null ? "—" : v.toLocaleString("en-US", { maximumFractionDigits: digits });

const PAGE_CSS = `
*{box-sizing:border-box}
body{font-family:system-ui,-apple-system,sans-serif;margin:0 auto;padding:2rem;max-width:1400px;background:#0b0e14;color:#e6e6e6;line-height:1.45}
h1{font-size:1.9rem;margin:.2rem 0 .6rem}
a{color:#7dd3fc}
.muted{color:#9aa4b2}
.flag{padding:2px 10px;border-radius:999px;font-weight:600;white-space:nowrap;font-size:.85em}
.green{background:#14532d}.yellow{background:#713f12}.red{background:#7f1d1d}
.controls{display:flex;flex-wrap:wrap;gap:.6rem;align-items:center;margin:1rem 0}
.controls input[type=search]{flex:1 1 220px;min-height:44px;padding:.55rem .8rem;font-size:16px;color:#e6e6e6;background:#12161f;border:1px solid #2a3140;border-radius:8px}
.chip{min-height:44px;padding:.5rem 1rem;font-size:15px;color:#e6e6e6;background:#12161f;border:1px solid #2a3140;border-radius:999px;cursor:pointer}
.chip[aria-pressed=true]{background:#1e3a5f;border-color:#7dd3fc}
table{border-collapse:collapse;width:100%;font-size:14px}
th,td{padding:6px 8px;border-bottom:1px solid #222;text-align:left;vertical-align:top}
thead th{position:sticky;top:0;background:#0b0e14}
.reasons{color:#9aa4b2;max-width:420px}
.cards{display:none}
@media (max-width:720px){
  body{padding:1rem}
  h1{font-size:1.55rem}
  .desktop-table{display:none}
  .cards{display:block}
  .card{border:1px solid #232a38;border-radius:10px;padding:.9rem 1rem;margin-bottom:.7rem;background:#0e1219}
  .card-head{display:flex;justify-content:space-between;align-items:center;gap:.6rem}
  .card-head a{font-size:1.05rem;font-weight:600;text-decoration:none;padding:.35rem 0}
  .card-head .sn{color:#9aa4b2;font-weight:400}
  .stats{display:grid;grid-template-columns:repeat(3,1fr);gap:.55rem .8rem;margin-top:.7rem}
  .stat .k{display:block;font-size:.72rem;text-transform:uppercase;letter-spacing:.04em;color:#9aa4b2}
  .stat .v{font-size:1rem;font-variant-numeric:tabular-nums}
  .card .meta{margin-top:.65rem;font-size:.9rem;color:#c4ccd8}
  .card .reasons{margin-top:.4rem;font-size:.85rem;max-width:none}
  .api-links{font-size:.95rem;line-height:2}
  .api-links a{padding:.3rem 0}
}
`;

const FILTER_JS = `
<script>
(function(){
  var q=document.getElementById('q'),chips=[].slice.call(document.querySelectorAll('.chip')),flag='all';
  function apply(){
    var needle=q.value.trim().toLowerCase();
    document.querySelectorAll('[data-search]').forEach(function(el){
      var okFlag=flag==='all'||el.getAttribute('data-flag')===flag;
      var okText=!needle||el.getAttribute('data-search').indexOf(needle)>-1;
      el.style.display=okFlag&&okText?'':'none';
    });
  }
  q.addEventListener('input',apply);
  chips.forEach(function(c){c.addEventListener('click',function(){
    flag=c.getAttribute('data-filter');
    chips.forEach(function(x){x.setAttribute('aria-pressed',x===c?'true':'false')});
    apply();
  })});
})();
</script>`;

function statusPage(ranked: RiskAssessment[], asOf: string, cacheAgeSec: number, block: number | null): string {
  const counts = { green: 0, yellow: 0, red: 0 };
  for (const a of ranked) counts[a.flag]++;
  const trendText = (a: RiskAssessment) => {
    const tr = a.trend;
    return tr?.status === "ok"
      ? `em ${tr.deltas.emissionPercent ? (tr.deltas.emissionPercent.abs >= 0 ? "+" : "") + tr.deltas.emissionPercent.abs.toFixed(3) + "pp" : "—"}` +
        ` · px ${tr.deltas.priceTao?.relPct != null ? (tr.deltas.priceTao.relPct >= 0 ? "+" : "") + tr.deltas.priceTao.relPct.toFixed(1) + "%" : "—"}` +
        ` (${tr.windowHours?.toFixed(1)}h)`
      : "insufficient history";
  };
  const deregText = (a: RiskAssessment) =>
    a.deregistration ? `${a.deregistration.zone}${a.deregistration.rankFromBottom !== null ? ` (${a.deregistration.rankFromBottom} below)` : ""}` : "—";
  const searchAttr = (a: RiskAssessment) =>
    `data-flag="${a.flag}" data-search="${esc((a.netuid + " " + a.name).toLowerCase())}"`;
  const rows = ranked.map((a) => {
    const s = a.snapshot;
    return `<tr ${searchAttr(a)}><td>${a.netuid}</td><td><a href="/subnet/${a.netuid}">${esc(a.name)}</a></td>` +
      `<td><span class="flag ${a.flag}">${a.flag} ${a.score}</span></td>` +
      `<td>${esc(deregText(a))}</td>` +
      `<td>${fmt(s.emissionPercent, 3)}%</td><td>${fmt(s.emissionsPerDayTao, 1)}</td>` +
      `<td>${fmt(s.poolTao, 0)}</td><td>${fmt(s.priceTao, 5)}</td>` +
      `<td>${fmt(s.priceChange24hPct, 1)}%</td><td>${fmt(s.registeredNeurons, 0)}</td>` +
      `<td>${esc(trendText(a))}</td>` +
      `<td class="reasons">${esc(a.reasons.join("; "))}</td></tr>`;
  }).join("\n");
  const stat = (k: string, v: string) => `<div class="stat"><span class="k">${k}</span><span class="v">${v}</span></div>`;
  const cards = ranked.map((a) => {
    const s = a.snapshot;
    return `<article class="card" ${searchAttr(a)}>` +
      `<div class="card-head"><a href="/subnet/${a.netuid}"><span class="sn">SN${a.netuid}</span> ${esc(a.name)}</a>` +
      `<span class="flag ${a.flag}">${a.flag} ${a.score}</span></div>` +
      `<div class="stats">` +
      stat("Emission", `${fmt(s.emissionPercent, 3)}%`) +
      stat("TAO/day", fmt(s.emissionsPerDayTao, 1)) +
      stat("Pool TAO", fmt(s.poolTao, 0)) +
      stat("Alpha price", fmt(s.priceTao, 5)) +
      stat("24h", `${fmt(s.priceChange24hPct, 1)}%`) +
      stat("Neurons", fmt(s.registeredNeurons, 0)) +
      `</div>` +
      `<div class="meta">Deregistration: ${esc(deregText(a))} · Trend: ${esc(trendText(a))}</div>` +
      `<div class="reasons">${esc(a.reasons.join("; "))}</div></article>`;
  }).join("\n");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SubnetScope — Bittensor subnet health & risk</title>
<style>${PAGE_CSS}</style></head><body>
<h1>SubnetScope</h1>
<p>Bittensor subnet health &amp; risk flags for developers and agents.
Data as of ${esc(asOf)} (cache age ${cacheAgeSec}s${block ? `, block ${block}` : ""}).
${ranked.length} subnets: ${counts.green} green, ${counts.yellow} yellow, ${counts.red} red.</p>
<p class="api-links">API: <a href="/v1/compare">/v1/compare</a> · <a href="/v1/subnets">/v1/subnets</a> ·
<a href="/health">/health</a> · MCP over HTTP at <code>POST /mcp</code></p>
<div class="controls">
<input type="search" id="q" placeholder="Search subnet name or number…" aria-label="Search subnets">
<button class="chip" data-filter="all" aria-pressed="true">All</button>
<button class="chip" data-filter="green" aria-pressed="false">Green ${counts.green}</button>
<button class="chip" data-filter="yellow" aria-pressed="false">Yellow ${counts.yellow}</button>
<button class="chip" data-filter="red" aria-pressed="false">Red ${counts.red}</button>
</div>
<div class="cards">${cards}</div>
<table class="desktop-table"><thead><tr><th>SN</th><th>Name</th><th>Flag</th><th>Deregistration</th><th>Emission %</th>
<th>TAO/day</th><th>Pool TAO</th><th>Alpha price</th><th>24h</th><th>Neurons</th><th>Trend</th><th>Reasons</th></tr></thead>
<tbody>${rows}</tbody></table>
<p class="muted">Sources: tao.com public Data API + TaoMarketCap (no API key).
Fields no source provides are shown as —, never fabricated. Not financial advice.</p>
${FILTER_JS}
</body></html>`;
}

function detailPage(a: RiskAssessment, asOf: string): string {
  const s = a.snapshot;
  const d = a.deregistration;
  const tr = a.trend;
  const row = (k: string, v: unknown) =>
    `<tr><td>${esc(k)}</td><td>${esc(v ?? "— (no source)")}</td></tr>`;
  const delta = (label: string, dd: { abs: number; relPct: number | null } | null, unit: string) =>
    row(label, dd === null ? null
      : `${dd.abs >= 0 ? "+" : ""}${dd.abs.toFixed(4)} ${unit}` +
        (dd.relPct !== null ? ` (${dd.relPct >= 0 ? "+" : ""}${dd.relPct.toFixed(2)}%)` : ""));
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SN${a.netuid} ${esc(a.name)} — SubnetScope</title>
<style>${PAGE_CSS}
body{max-width:860px}
table{margin-bottom:1.5rem}
td:first-child{color:#c4ccd8;width:46%}
td:last-child{font-variant-numeric:tabular-nums;word-break:break-word}
.back{display:inline-block;padding:.6rem 0;font-size:1rem}
h2{margin-top:1.8rem}
@media (max-width:720px){table{font-size:15px}th,td{padding:9px 8px}}
</style></head><body>
<p><a class="back" href="/">← all subnets</a></p>
<h1>SN${a.netuid} ${esc(a.name)} <span class="flag ${a.flag}">${a.flag} ${a.score}/100</span></h1>
<p class="muted">Data as of ${esc(asOf)}. Sources: ${esc(s.sources.join(", "))}.
Missing fields: ${esc(s.missing.length ? s.missing.join(", ") : "none")}.</p>
<h2>Signals</h2>
<table>
${row("Alpha price (TAO)", fmt(s.priceTao, 5))}
${row("Price change 24h / 1w %", s.priceChange24hPct === null ? null : `${s.priceChange24hPct.toFixed(2)} / ${s.priceChange1wPct?.toFixed(2) ?? "—"}`)}
${row("Market cap (TAO)", fmt(s.marketCapTao, 0))}
${row("dTAO pool (TAO)", fmt(s.poolTao, 0))}
${row("Volume 24h buy/sell (TAO)", s.buyVolume24hTao === null ? null : `${fmt(s.buyVolume24hTao, 1)} / ${fmt(s.sellVolume24hTao, 1)}`)}
${row("Emission share %", fmt(s.emissionPercent, 3))}
${row("Emissions (TAO/day)", fmt(s.emissionsPerDayTao, 1))}
${row("Miner / validator emissions (TAO/day)", s.minerEmissionsPerDayTao === null ? null : `${fmt(s.minerEmissionsPerDayTao, 1)} / ${fmt(s.validatorEmissionsPerDayTao, 1)}`)}
${row("Incentive burn %", fmt(s.incentiveBurnPercent, 2))}
${row("Tempo", s.tempo)}
${row("Registered neurons", s.registeredNeurons)}
${row("Validators / miners (derived)", s.validatorCount === null ? null : `${s.validatorCount} / ${s.minerCount ?? "—"}`)}
${row("Top-1 / top-5 validator stake %", s.topValidatorStakePct === null ? null : `${s.topValidatorStakePct.toFixed(1)} / ${s.top5ValidatorStakePct?.toFixed(1) ?? "—"}`)}
${row("Registration cost (TAO)", fmt(s.registrationCostTao, 4))}
${row("Blocks since last step", s.blocksSinceLastStep)}
</table>
<h2>Reasons</h2>
<ul>${a.reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>
<h2>Deregistration distance</h2>
${d ? `<table>
${row("Zone", d.zone)}
${row("Spot alpha price rank", d.priceRank === null ? null : `${d.priceRank}/${d.subnetCount}`)}
${row("Subnets below (spot price)", d.rankFromBottom)}
${row("Multiple of lowest spot price", d.multipleOfLowestPrice?.toFixed(2))}
${row("Emission rank", d.emissionRank)}
${row("Immunity", "unknown — no source provides registration block/age")}
${row("Basis", d.basis)}
</table>` : "<p>Unknown.</p>"}
<h2>Trend</h2>
${tr?.status === "ok" ? `<table>
${row("Window", `${tr.previousAt} -> ${tr.currentAt} (${tr.windowHours?.toFixed(2)}h, ${tr.historyPoints} history points)`)}
${row("Flag / score from", `${tr.flagFrom} / ${tr.scoreFrom}`)}
${delta("Emission share delta", tr.deltas.emissionPercent, "pp")}
${delta("Alpha price delta", tr.deltas.priceTao, "TAO")}
${delta("Pool delta", tr.deltas.poolTao, "TAO")}
${delta("Registered neurons delta", tr.deltas.registeredNeurons, "neurons")}
</table>` : `<p>${esc(tr?.note ?? "insufficient history")}</p>`}
<p class="muted">JSON: <a href="/v1/subnets/${a.netuid}/risk">/v1/subnets/${a.netuid}/risk</a>.
Not financial advice.</p>
</body></html>`;
}

export async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname;

    if (path === "/health") {
      const { data, cacheAgeSec } = await getOverview();
      return sendJson(res, 200, {
        ok: true, version: "0.2.0", asOf: data.asOf, cacheAgeSec,
        blockNumber: data.blockNumber, subnetCount: data.subnetCount,
      });
    }
    if (path === "/") {
      const { data, cacheAgeSec } = await getOverview();
      const ranked = await getCompare();
      const html = statusPage(ranked, data.asOf, cacheAgeSec, data.blockNumber);
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }
    if (path === "/v1/subnets") {
      const { data, cacheAgeSec } = await getOverview();
      return sendJson(res, 200, { asOf: data.asOf, cacheAgeSec, subnets: data.subnets });
    }
    const detailMatch = path.match(/^\/subnet\/([^/]+)$/);
    if (detailMatch) {
      const { data } = await getOverview();
      const risk = await getRisk(decodeURIComponent(detailMatch[1]));
      if (!risk) return sendJson(res, 404, { error: "subnet not found" });
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(detailPage(risk, data.asOf));
      return;
    }
    const subnetMatch = path.match(/^\/v1\/subnets\/([^/]+)$/);
    if (subnetMatch) {
      const { data } = await getOverview();
      const s = findSubnet(data, decodeURIComponent(subnetMatch[1]));
      if (!s) return sendJson(res, 404, { error: "subnet not found" });
      const dereg = deregistrationContext(data.subnets).get(s.netuid) ?? null;
      const trend = computeTrend(await loadHistory(), assess(s, dereg), data.asOf);
      return sendJson(res, 200, { ...s, deregistration: dereg, trend });
    }
    const riskMatch = path.match(/^\/v1\/subnets\/([^/]+)\/risk$/);
    if (riskMatch) {
      const risk = await getRisk(decodeURIComponent(riskMatch[1]));
      return risk ? sendJson(res, 200, risk) : sendJson(res, 404, { error: "subnet not found" });
    }
    if (path === "/v1/compare") {
      const param = url.searchParams.get("netuids");
      const netuids = param ? param.split(",").map(Number).filter(Number.isFinite) : undefined;
      const ranked = await getCompare(netuids);
      return sendJson(res, 200, ranked.map((a) => ({
        netuid: a.netuid, name: a.name, flag: a.flag, score: a.score,
        emissionPercent: a.snapshot.emissionPercent, poolTao: a.snapshot.poolTao,
        reasons: a.reasons, deregistration: a.deregistration, trend: a.trend,
      })));
    }
    if (path === "/v1/alerts") {
      const since = url.searchParams.get("since") ?? "1970-01-01T00:00:00.000Z";
      return sendJson(res, 200, await alertsSince(since));
    }
    if (path === "/mcp" && req.method === "POST") {
      const body = await readBody(req);
      const server = buildMcpServer();
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      res.on("close", () => { transport.close(); server.close(); });
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
      return;
    }
    return sendJson(res, 404, { error: "not found", routes: ["/", "/health", "/v1/subnets", "/v1/subnets/{netuid}", "/v1/subnets/{netuid}/risk", "/v1/compare", "/v1/alerts?since=", "/subnet/{netuid}", "POST /mcp"] });
  } catch (err) {
    return sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
  }
}
