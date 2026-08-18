import "dotenv/config";

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value;
}

function optional(name: string): string | undefined {
  return process.env[name] || undefined;
}

export const config = {
  databasePath: required("DATABASE_PATH", "./trackr.sqlite"),
  schedulerTickMs: Number(required("SCHEDULER_TICK_MS", "60000")),
  // IANA zone name — used for the IN_TRANSIT day/night window below. Set
  // explicitly rather than relying on the container's system TZ (which
  // defaults to UTC on node:slim images, not wherever you actually are).
  timezone: process.env.TRACKR_TIMEZONE ?? "America/Denver",

  usps: {
    clientId: optional("USPS_CLIENT_ID"),
    clientSecret: optional("USPS_CLIENT_SECRET"),
  },
  ups: {
    clientId: optional("UPS_CLIENT_ID"),
    clientSecret: optional("UPS_CLIENT_SECRET"),
    // UPS uses separate hosts for the sandbox ("Customer Integration
    // Environment") vs production; default to sandbox until you're ready.
    sandbox: (process.env.UPS_ENV ?? "sandbox") !== "production",
  },
  fedex: {
    clientId: optional("FEDEX_CLIENT_ID"),
    clientSecret: optional("FEDEX_CLIENT_SECRET"),
    sandbox: (process.env.FEDEX_ENV ?? "sandbox") !== "production",
  },
  trackingmore: {
    apiKey: optional("TRACKINGMORE_API_KEY"),
    monthlyCreditLimit: Number(process.env.TRACKINGMORE_MONTHLY_CREDIT_LIMIT ?? "50"),
  },
  // Base polling intervals per tier, in hours — actual interval is this ±15%
  // jitter (see scheduler/tiers.ts). ETA_TODAY/SETTLED/STALE run round the
  // clock; IN_TRANSIT is additionally time-of-day aware (see below) since
  // almost nothing scans overnight — checks outside the day window snap
  // forward to the next morning instead of firing on the flat interval.
  tiers: {
    inTransitHours: Number(process.env.TIER_IN_TRANSIT_HOURS ?? "1.5"),
    inTransitDayStartHour: Number(process.env.TIER_IN_TRANSIT_DAY_START_HOUR ?? "5"),
    inTransitDayEndHour: Number(process.env.TIER_IN_TRANSIT_DAY_END_HOUR ?? "23"),
    etaTodayHours: Number(process.env.TIER_ETA_TODAY_HOURS ?? "1"),
    settledHours: Number(process.env.TIER_SETTLED_HOURS ?? "24"),
    staleHours: Number(process.env.TIER_STALE_HOURS ?? "24"),
  },
  discord: {
    token: optional("DISCORD_TOKEN"),
    clientId: optional("DISCORD_CLIENT_ID"),
    // If set, commands register instantly to one guild (good for dev).
    // Omit for global commands, which can take up to an hour to propagate.
    guildId: optional("DISCORD_GUILD_ID"),
  },
  bluebubbles: {
    serverUrl: optional("BLUEBUBBLES_SERVER_URL"),
    password: optional("BLUEBUBBLES_PASSWORD"),
    // Where WE listen for BlueBubbles' webhook POSTs — must be reachable
    // from the Mac running the BlueBubbles server.
    webhookPort: Number(process.env.BLUEBUBBLES_WEBHOOK_PORT ?? "8090"),
    webhookPath: process.env.BLUEBUBBLES_WEBHOOK_PATH ?? "/webhook/bluebubbles",
    // Host the BlueBubbles Mac should use to reach US, for webhook
    // registration. "localhost" is almost always wrong here since the
    // server usually runs on a different machine — override if LAN
    // auto-detection (see imessage/network.ts) picks the wrong interface.
    callbackHost: optional("BLUEBUBBLES_CALLBACK_HOST"),
  },
};
