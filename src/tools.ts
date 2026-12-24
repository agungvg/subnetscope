import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { findSubnet, getCompare, getOverview, getRisk } from "./service.js";
import { alertsSince, loadHistory } from "./store.js";
import { assess, deregistrationContext } from "./risk.js";
import { computeTrend } from "./trend.js";

const json = (data: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
});
const fail = (message: string) => ({
  content: [{ type: "text" as const, text: message }],
  isError: true,
});

export function buildMcpServer(): McpServer {
  const server = new McpServer({ name: "subnetscope", version: "0.2.0" });

  server.registerTool(
    "subnet_overview",
    {
      description:
        "Live Bittensor subnet snapshot(s): alpha price, dTAO pool, emissions, tempo, registered neurons, registration cost. Single-subnet view also includes deregistration distance and trend vs recorded history. Omit netuid for all subnets (summary fields only).",
      inputSchema: { netuid: z.number().int().optional() },
    },
    async ({ netuid }) => {
      const { data, cacheAgeSec } = await getOverview();
      if (netuid === undefined) {
        return json({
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
      const s = findSubnet(data, netuid);
      if (!s) return fail(`subnet ${netuid} not found`);
      const dereg = deregistrationContext(data.subnets).get(s.netuid) ?? null;
      const trend = computeTrend(await loadHistory(), assess(s, dereg), data.asOf);
      return json({ asOf: data.asOf, cacheAgeSec, subnet: s, deregistration: dereg, trend });
    },
  );

  server.registerTool(
    "subnet_risk",
    {
      description:
        "Risk assessment for one subnet (netuid or name): green/yellow/red flag, score 0-100, reasons, deregistration distance (spot-price-rank proxy for the on-chain moving-price rule), trend vs recorded history, full snapshot incl. validator stake concentration.",
      inputSchema: { subnet: z.union([z.number().int(), z.string()]) },
    },
    async ({ subnet }) => {
      const risk = await getRisk(subnet);
      return risk ? json(risk) : fail(`subnet ${subnet} not found`);
    },
  );

  server.registerTool(
    "compare_subnets",
    {
      description:
        "Risk assessments ranked safest-first. Omit netuids for all subnets; pass a list to compare a subset.",
      inputSchema: { netuids: z.array(z.number().int()).optional() },
    },
    async ({ netuids }) => {
      const ranked = await getCompare(netuids);
      return json(ranked.map((a) => ({
        netuid: a.netuid, name: a.name, flag: a.flag, score: a.score,
        emissionPercent: a.snapshot.emissionPercent,
        poolTao: a.snapshot.poolTao, reasons: a.reasons,
        deregistration: a.deregistration && {
          zone: a.deregistration.zone,
          rankFromBottom: a.deregistration.rankFromBottom,
          multipleOfLowestPrice: a.deregistration.multipleOfLowestPrice,
        },
        trend: a.trend && {
          status: a.trend.status, windowHours: a.trend.windowHours,
          emissionDeltaPp: a.trend.deltas.emissionPercent?.abs ?? null,
          priceDeltaPct: a.trend.deltas.priceTao?.relPct ?? null,
          poolDeltaPct: a.trend.deltas.poolTao?.relPct ?? null,
          neuronsDelta: a.trend.deltas.registeredNeurons?.abs ?? null,
        },
      })));
    },
  );

  server.registerTool(
    "alerts_since",
    {
      description: "Recorded risk-flag change alerts since an ISO timestamp.",
      inputSchema: { since: z.string() },
    },
    async ({ since }) => json(await alertsSince(since)),
  );

  return server;
}
