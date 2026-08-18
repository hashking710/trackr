import { config } from "../config.js";
import { fetchJson } from "../httpUtil.js";
import type { ScanEvent, TrackingResult } from "../types.js";
import { CachedToken } from "./oauthToken.js";

/**
 * USPS "APIs" platform (developers.usps.com), Tracking API v3.
 *
 * NOTE: developers.usps.com renders its full reference as an interactive
 * Swagger/Redoc page that isn't fetchable as plain docs, so the field names
 * below (statusCategory, trackingEvents[].eventTimestamp, etc.) are
 * best-effort from public examples/SDKs, not a verified live response.
 * Run `npm run track usps <number>` once you have real credentials — it
 * prints the raw JSON alongside the parsed result, so if a field name is
 * off it'll be obvious immediately and easy to patch in parseUspsResponse.
 */

const TOKEN_URL = "https://apis.usps.com/oauth2/v3/token";
const TRACKING_URL = "https://apis.usps.com/tracking/v3/tracking";

interface UspsTrackingEvent {
  eventType?: string;
  eventTimestamp?: string;
  eventCity?: string;
  eventState?: string;
  eventZIP?: string;
  eventCountry?: string;
}

interface UspsTrackingResponse {
  trackingNumber?: string;
  status?: string;
  statusCategory?: string;
  statusSummary?: string;
  expectedDeliveryDate?: string;
  expectedDeliveryTimestamp?: string;
  trackingEvents?: UspsTrackingEvent[];
}

function parseTimestamp(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? fallback : parsed;
}

export function parseUspsResponse(data: UspsTrackingResponse, now = Date.now()): TrackingResult {
  const statusCategory = (data.statusCategory ?? "").toLowerCase();
  const status = data.status ?? data.statusSummary ?? "Unknown";

  const delivered = statusCategory.includes("delivered");
  const exception = ["alert", "return", "undeliverable", "delay", "held"].some((s) => statusCategory.includes(s));
  const outForDelivery = statusCategory.includes("out for delivery") || status.toLowerCase().includes("out for delivery");

  const expectedDeliveryDate = (data.expectedDeliveryDate ?? data.expectedDeliveryTimestamp ?? "").slice(0, 10) || null;

  const events: ScanEvent[] = (data.trackingEvents ?? []).map((e) => ({
    occurredAt: parseTimestamp(e.eventTimestamp, now),
    location: [e.eventCity, e.eventState].filter(Boolean).join(", ") || null,
    description: e.eventType ?? "Update",
    rawStatus: e.eventType ?? "",
  }));

  return { status, delivered, exception, outForDelivery, expectedDeliveryDate, events };
}

export function createUspsClient() {
  const clientId = config.usps.clientId;
  const clientSecret = config.usps.clientSecret;
  if (!clientId || !clientSecret) {
    throw new Error("USPS_CLIENT_ID / USPS_CLIENT_SECRET not set");
  }

  const token = new CachedToken(async () => {
    const json = await fetchJson<{ access_token: string; expires_in: number }>(
      TOKEN_URL,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, grant_type: "client_credentials" }),
      },
      "USPS OAuth",
    );
    return { token: json.access_token, expiresInSec: json.expires_in };
  });

  async function fetchRaw(trackingNumber: string): Promise<UspsTrackingResponse> {
    const accessToken = await token.get();
    return fetchJson<UspsTrackingResponse>(
      `${TRACKING_URL}/${encodeURIComponent(trackingNumber)}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
      "USPS tracking request",
    );
  }

  return {
    carrier: "usps" as const,
    fetchRaw,
    async fetchStatus(trackingNumber: string): Promise<TrackingResult> {
      return parseUspsResponse(await fetchRaw(trackingNumber));
    },
  };
}
