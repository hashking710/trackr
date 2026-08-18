import { config } from "../config.js";
import { fetchJson } from "../httpUtil.js";
import type { ScanEvent, TrackingResult } from "../types.js";
import { CachedToken } from "./oauthToken.js";

/**
 * FedEx Track API (developer.fedex.com), OAuth2 client-credentials + /track/v1.
 * Field names below are from FedEx's general docs/examples, not a verified
 * live response (their full reference is gated behind an interactive
 * Swagger UI). Run `npm run track fedex <number>` once you have credentials
 * — it prints raw JSON next to the parsed result so mismatches are easy to
 * spot and fix in parseFedexResponse.
 */

interface FedexScanEvent {
  date?: string; // ISO timestamp
  eventType?: string;
  eventDescription?: string;
  scanLocation?: { city?: string; stateOrProvinceCode?: string };
}

interface FedexTrackResult {
  latestStatusDetail?: { code?: string; description?: string; statusByLocale?: string };
  estimatedDeliveryTimeWindow?: { window?: { begins?: string; ends?: string } };
  scanEvents?: FedexScanEvent[];
}

interface FedexTrackResponse {
  output?: { completeTrackResults?: { trackResults?: FedexTrackResult[] }[] };
}

export function parseFedexResponse(data: FedexTrackResponse, now = Date.now()): TrackingResult {
  const result = data.output?.completeTrackResults?.[0]?.trackResults?.[0];
  const detail = result?.latestStatusDetail;
  const status = detail?.description ?? detail?.statusByLocale ?? "Unknown";
  const code = detail?.code;
  const statusLower = status.toLowerCase();

  const delivered = code === "DL" || statusLower.includes("delivered");
  const exception = code === "DE" || /exception|delay|return|held/.test(statusLower);
  const outForDelivery = code === "OD" || statusLower.includes("out for delivery");

  const expectedDeliveryDate = (result?.estimatedDeliveryTimeWindow?.window?.ends ?? "").slice(0, 10) || null;

  const events: ScanEvent[] = (result?.scanEvents ?? []).map((e) => {
    const parsed = e.date ? Date.parse(e.date) : NaN;
    return {
      occurredAt: Number.isNaN(parsed) ? now : parsed,
      location: [e.scanLocation?.city, e.scanLocation?.stateOrProvinceCode].filter(Boolean).join(", ") || null,
      description: e.eventDescription ?? "Update",
      rawStatus: e.eventType ?? "",
    };
  });

  return { status, delivered, exception, outForDelivery, expectedDeliveryDate, events };
}

export function createFedexClient() {
  const clientId = config.fedex.clientId;
  const clientSecret = config.fedex.clientSecret;
  if (!clientId || !clientSecret) {
    throw new Error("FEDEX_CLIENT_ID / FEDEX_CLIENT_SECRET not set");
  }

  const host = config.fedex.sandbox ? "https://apis-sandbox.fedex.com" : "https://apis.fedex.com";

  const token = new CachedToken(async () => {
    const json = await fetchJson<{ access_token: string; expires_in: number }>(
      `${host}/oauth/token`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "client_credentials",
          client_id: clientId,
          client_secret: clientSecret,
        }).toString(),
      },
      "FedEx OAuth",
    );
    return { token: json.access_token, expiresInSec: json.expires_in };
  });

  async function fetchRaw(trackingNumber: string): Promise<FedexTrackResponse> {
    const accessToken = await token.get();
    return fetchJson<FedexTrackResponse>(
      `${host}/track/v1/trackingnumbers`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          "X-locale": "en_US",
        },
        body: JSON.stringify({
          trackingInfo: [{ trackingNumberInfo: { trackingNumber } }],
          includeDetailedScans: true,
        }),
      },
      "FedEx tracking request",
    );
  }

  return {
    carrier: "fedex" as const,
    fetchRaw,
    async fetchStatus(trackingNumber: string): Promise<TrackingResult> {
      return parseFedexResponse(await fetchRaw(trackingNumber));
    },
  };
}
