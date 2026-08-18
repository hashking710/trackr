import type { Client } from "discord.js";
import { openDb } from "./db/client.js";
import { config } from "./config.js";
import { registerConfiguredCarriers } from "./carriers/index.js";
import { registeredCarriers } from "./carriers/registry.js";
import { Scheduler } from "./scheduler/scheduler.js";
import { startDiscordBot } from "./discord/bot.js";
import { startWebhookServer } from "./imessage/webhookServer.js";
import { ensureWebhookRegistered, sendText } from "./imessage/client.js";
import { webhookCallbackUrl } from "./imessage/network.js";
import { resyncSchedule } from "./scheduler/resync.js";
import { buildNotificationEmbed } from "./discord/format.js";
import { buildNotificationText } from "./imessage/format.js";

registerConfiguredCarriers();
console.log(`Trackr carriers active: ${registeredCarriers().join(", ") || "(none — set API credentials in .env)"}`);

const db = openDb();
const imessageEnabled = !!(config.bluebubbles.serverUrl && config.bluebubbles.password);

// Assigned once the bot logs in, below — declared first so the scheduler's
// notification callback (which only ever fires later, after startup) can
// close over it without a circular construction order.
let discordClient: Client | null = null;

const scheduler = new Scheduler(db, {
  tickMs: config.schedulerTickMs,
  onNewEvents: (pkg, events, isMilestone) => {
    console.log(`[notify] package ${pkg.id} (${pkg.carrier} ${pkg.tracking_number}) has ${events.length} new event(s):`);
    for (const e of events) console.log(`  - ${e.description}`);

    // "milestones" mode only notifies on a tier transition or a package's
    // first-ever resolved status, suppressing the in-between
    // facility-to-facility scan noise "detailed" mode sends.
    if (pkg.notify_mode === "milestones" && !isMilestone) return;

    if (pkg.owner_channel === "discord" && discordClient) {
      discordClient.users
        .fetch(pkg.owner_ref)
        .then((user) => user.send({ embeds: [buildNotificationEmbed(pkg, events)] }))
        .catch((err) => console.error("[discord] failed to DM update:", err));
    }

    if (pkg.owner_channel === "imessage" && imessageEnabled) {
      sendText(pkg.owner_ref, buildNotificationText(pkg, events)).catch((err) =>
        console.error("[imessage] failed to send update:", err),
      );
    }
  },
});

if (config.discord.token) {
  discordClient = await startDiscordBot(db, scheduler);
} else {
  console.warn("[discord] DISCORD_TOKEN not set — bot disabled");
}

if (imessageEnabled) {
  startWebhookServer(db, scheduler);
  try {
    const callbackUrl = webhookCallbackUrl();
    await ensureWebhookRegistered(callbackUrl);
    console.log(`[imessage] webhook registered: ${callbackUrl}`);
  } catch (err) {
    console.warn(
      `[imessage] webhook auto-registration failed (${(err as Error).message}); register it manually in the BlueBubbles server app: Settings -> API & Webhooks -> Add Webhook`,
    );
  }
} else {
  console.warn("[imessage] BLUEBUBBLES_SERVER_URL / BLUEBUBBLES_PASSWORD not set — iMessage disabled");
}

const resynced = resyncSchedule(db);
if (resynced > 0) console.log(`[scheduler] resynced ${resynced} package(s) to the current cadence config`);

scheduler.start();
console.log(`Trackr scheduler running, tick every ${config.schedulerTickMs}ms`);
