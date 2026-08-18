import { randomUUID } from "node:crypto";
import { config } from "../config.js";
import { fetchJson } from "../httpUtil.js";

/**
 * BlueBubbles server REST API. Verified live against a real server
 * (2026-08-17): auth, /server/info, /message/text send path*, and the
 * webhook create/list/delete endpoints below all confirmed working as
 * written. (*text send confirmed via successful webhook round-trip on a
 * reply, not a directly-observed delivery — see webhookServer.ts.)
 */

function apiUrl(path: string): string {
  const base = config.bluebubbles.serverUrl;
  if (!base) throw new Error("BLUEBUBBLES_SERVER_URL not set");
  const password = config.bluebubbles.password;
  if (!password) throw new Error("BLUEBUBBLES_PASSWORD not set");
  return `${base.replace(/\/$/, "")}/api/v1${path}?password=${encodeURIComponent(password)}`;
}

export async function sendText(chatGuid: string, message: string): Promise<void> {
  await fetchJson(
    apiUrl("/message/text"),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chatGuid,
        tempGuid: `temp-${randomUUID()}`,
        message,
        method: "private-api",
      }),
    },
    "BlueBubbles send",
  );
}

interface WebhookEntry {
  id: number;
  url: string;
  events: string[];
}

async function listWebhooks(): Promise<WebhookEntry[]> {
  const body = await fetchJson<{ data?: WebhookEntry[] }>(apiUrl("/webhook"), {}, "BlueBubbles webhook list");
  return body.data ?? [];
}

async function createWebhook(webhookUrl: string): Promise<void> {
  await fetchJson(
    apiUrl("/webhook"),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: webhookUrl, events: ["new-message"] }),
    },
    "BlueBubbles webhook registration",
  );
}

/** Registers our webhook URL only if it isn't already registered — the
 * create endpoint isn't idempotent and will pile up duplicates otherwise. */
export async function ensureWebhookRegistered(webhookUrl: string): Promise<void> {
  const existing = await listWebhooks();
  if (existing.some((w) => w.url === webhookUrl)) return;
  await createWebhook(webhookUrl);
}
