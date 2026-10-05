import { config } from "../config.js";
import type { TrackingResult, Tier } from "../types.js";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** Base intervals, configurable via TIER_*_HOURS env vars; jitter spreads them back out. */
const BASE_INTERVAL_MS: Record<Tier, number> = {
  IN_TRANSIT: config.tiers.inTransitHours * HOUR,
  ETA_TODAY: config.tiers.etaTodayHours * HOUR,
  SETTLED: config.tiers.settledHours * HOUR,
  STALE: config.tiers.staleHours * HOUR,
};

const JITTER_RATIO = 0.15; // ±10-15%, use the upper bound as the cap

/** How long after settling (delivered/exception) to keep polling for correction scans. */
const SETTLED_POLL_WINDOW_MS = 2.5 * DAY;

/** No scan in this long (and not settled) => STALE. */
const STALE_THRESHOLD_MS = 5 * DAY;

/** Random deviation applied to the daytime-window snap point, so IN_TRANSIT
 * checks don't always resume at exactly the same clock minute every morning. */
const NIGHT_SNAP_JITTER_MS = 20 * 60 * 1000;

function jittered(baseMs: number): number {
  const jitter = 1 + (Math.random() * 2 - 1) * JITTER_RATIO;
  return Math.round(baseMs * jitter);
}

/** Hour-of-day (0-23) in config.timezone, independent of the process's system TZ. */
function localHour(ms: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: config.timezone,
    hour: "numeric",
    hour12: false,
  }).formatToParts(new Date(ms));
  const hour = Number(parts.find((p) => p.type === "hour")?.value);
  return hour === 24 ? 0 : hour; // some locales format midnight as "24"
}

/** Calendar date (YYYY-MM-DD) in config.timezone — for comparing against a
 * carrier's expectedDeliveryDate. Using the process's UTC date here instead
 * would misjudge "is this today?" for hours near local midnight. */
export function localDateString(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: config.timezone }).format(new Date(ms));
}

function isDaytimeHour(hour: number): boolean {
  return hour >= config.tiers.inTransitDayStartHour && hour < config.tiers.inTransitDayEndHour;
}

/** Next occurrence of the daytime window's start (config.timezone), today if
 * it hasn't happened yet, else tomorrow. Walks forward in 1h steps rather
 * than doing calendar math directly in an arbitrary IANA zone (DST-safe). */
function nextDaytimeStart(now: number): number {
  let t = now;
  // Walk to the start of the current local hour first so the loop below
  // lands exactly on an hour boundary rather than drifting by `now`'s minutes.
  t -= t % HOUR;
  for (let i = 0; i < 48; i++) {
    t += HOUR;
    if (localHour(t) === config.tiers.inTransitDayStartHour) return t;
  }
  return now + DAY; // shouldn't happen; fail safe rather than loop forever
}

/** IN_TRANSIT is time-of-day aware: tight interval during typical logistics
 * hours, but a check that would land overnight (or one requested while it's
 * already night) skips ahead to the next morning instead — almost nothing
 * scans between last pickup and the next day's routes starting, so a 2am
 * check just burns a request for no reason (and looks less human, not more). */
function inTransitNextPoll(now: number): number {
  const candidate = now + jittered(BASE_INTERVAL_MS.IN_TRANSIT);
  if (isDaytimeHour(localHour(now)) && isDaytimeHour(localHour(candidate))) {
    return candidate;
  }
  const daytimeStart = nextDaytimeStart(now);
  const jitteredStart = daytimeStart + Math.round((Math.random() * 2 - 1) * NIGHT_SNAP_JITTER_MS);
  return Math.max(daytimeStart, jitteredStart);
}

export function nextPollAt(tier: Tier, now: number): number {
  if (tier === "IN_TRANSIT") return inTransitNextPoll(now);
  return now + jittered(BASE_INTERVAL_MS[tier]);
}

export interface TierInput {
  /** Existing tier before this check, or null for a brand-new package. */
  previousTier: Tier | null;
  /** unix ms this package first entered SETTLED, if it has. */
  settledAt: number | null;
  /** unix ms of the most recent known carrier scan, before this check. */
  lastScanAt: number | null;
}

export interface TierDecision {
  tier: Tier;
  nextPollAt: number | null; // null => polling disabled
  settledAt: number | null;
  pollingDisabled: boolean;
  lastScanAt: number | null;
}

function isToday(isoDate: string, now: number): boolean {
  return isoDate === localDateString(now);
}

function latestEventTime(result: TrackingResult, fallback: number | null): number | null {
  if (result.events.length === 0) return fallback;
  return result.events.reduce((max, e) => Math.max(max, e.occurredAt), fallback ?? 0);
}

/**
 * Decides the next tier/poll time from a fresh tracking result. Pure
 * function so the cadence rules can be unit-tested / simulated without a
 * carrier client or DB.
 */
export function evaluateTier(input: TierInput, result: TrackingResult, now: number): TierDecision {
  const lastScanAt = latestEventTime(result, input.lastScanAt);

  if (result.delivered || result.exception) {
    const settledAt = input.settledAt ?? now;
    const withinCorrectionWindow = now - settledAt < SETTLED_POLL_WINDOW_MS;
    return {
      tier: "SETTLED",
      settledAt,
      lastScanAt,
      pollingDisabled: !withinCorrectionWindow,
      nextPollAt: withinCorrectionWindow ? nextPollAt("SETTLED", now) : null,
    };
  }

  const etaIsToday = result.expectedDeliveryDate !== null && isToday(result.expectedDeliveryDate, now);
  if (result.outForDelivery || etaIsToday) {
    return {
      tier: "ETA_TODAY",
      settledAt: null,
      lastScanAt,
      pollingDisabled: false,
      nextPollAt: nextPollAt("ETA_TODAY", now),
    };
  }

  const stale = lastScanAt !== null && now - lastScanAt >= STALE_THRESHOLD_MS;
  if (stale) {
    return {
      tier: "STALE",
      settledAt: null,
      lastScanAt,
      pollingDisabled: false,
      nextPollAt: nextPollAt("STALE", now),
    };
  }

  return {
    tier: "IN_TRANSIT",
    settledAt: null,
    lastScanAt,
    pollingDisabled: false,
    nextPollAt: nextPollAt("IN_TRANSIT", now),
  };
}
