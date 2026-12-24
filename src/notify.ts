import type { Alert } from "./types.js";

/**
 * Flag-change notifier. Dry-run by default: real sends happen only when
 * ALERTS_DRY_RUN=false AND the channel env vars are set.
 *   Telegram: TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID
 *   Discord:  DISCORD_WEBHOOK_URL
 */
export function formatAlert(a: Alert): string {
  return `SubnetScope: SN${a.netuid}${a.name ? ` (${a.name})` : ""} ${a.from} -> ${a.to} (score ${a.score})\n${a.reasons.join("\n")}`;
}

export async function notifyAlerts(
  alerts: Alert[],
  fetchImpl: typeof fetch = fetch,
): Promise<{ channel: string; dryRun: boolean; sent: number }[]> {
  const dryRun = process.env.ALERTS_DRY_RUN !== "false";
  const results: { channel: string; dryRun: boolean; sent: number }[] = [];
  if (alerts.length === 0) return results;
  const text = alerts.map(formatAlert).join("\n\n");

  const tgToken = process.env.TELEGRAM_BOT_TOKEN;
  const tgChat = process.env.TELEGRAM_CHAT_ID;
  if (tgToken && tgChat) {
    if (!dryRun) {
      await fetchImpl(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: tgChat, text }),
      });
    }
    results.push({ channel: "telegram", dryRun, sent: alerts.length });
  }

  const discord = process.env.DISCORD_WEBHOOK_URL;
  if (discord) {
    if (!dryRun) {
      await fetchImpl(discord, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content: text.slice(0, 1900) }),
      });
    }
    results.push({ channel: "discord", dryRun, sent: alerts.length });
  }
  return results;
}
