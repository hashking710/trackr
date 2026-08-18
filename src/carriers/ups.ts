import { randomUUID } from "node:crypto";
import { config } from "../config.js";
import { fetchJson } from "../httpUtil.js";
import type { ScanEvent, TrackingResult } from "../types.js";
import { CachedToken } from "./oauthToken.js";

/**
 * UPS Track API (developer.ups.com), OAuth2 client-credentials + /api/track/v1.
 * Response shape below follows UPS's published OpenAPI spec
 * (github.com/UPS-API/api-documentation/Tracking.yaml); not verified against
 * a live sandbox response. Run `npm run track ups <number>` once you have
 * credentials — it prints raw JSON next to the parsed result so any field
 * mismatch is easy to spot and fix in parseUpsResponse.
 */

interface UpsActivity {
  date?: string; // YYYYMMDD
  time?: string; // HHMMSS
  status?: { description?: string };
  location?: { address?: { city?: string; stateProvince?: string } };
}

interface UpsDeliveryDate {
  type?: string; // "SDD" scheduled, "RDD" rescheduled, "DEL" actual delivery
  date?: string; // YYYYMMDD
}

interface UpsPackage {
  currentStatus?: { code?: string; description?: string };
  statusDescription?: string;
  deliveryDate?: UpsDeliveryDate[];
  activity?: UpsActivity[];
}

interface UpsTrackResponse {
  trackResponse?: { shipment?: { package?: UpsPackage[] }[] };
}

function ymdToIso(ymd: string | undefined): string | null {
  if (!ymd || ymd.length !== 8) return null;
  return `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
}

function activityTimestamp(date: string | undefined, time: string | undefined, fallback: number): number {
  const iso = ymdToIso(date);
  if (!iso) return fallback;
  const hh = time?.slice(0, 2) ?? "00";
  const mm = time?.slice(2, 4) ?? "00";
  const ss = time?.slice(4, 6) ?? "00";
  const parsed = Date.parse(`${iso}T${hh}:${mm}:${ss}Z`);
  return Number.isNaN(parsed) ? fallback : parsed;
}

export function parseUpsResponse(data: UpsTrackResponse, now = Date.now()): TrackingResult {
  const pkg = data.trackResponse?.shipment?.[0]?.package?.[0];
  const status = pkg?.currentStatus?.description ?? pkg?.statusDescription ?? "Unknown";
  const statusLower = status.toLowerCase();

  const delivered = statusLower.includes("delivered");
  const exception = /exception|delay|return|held|undeliverable/.test(statusLower);
  const outForDelivery = statusLower.includes("out for delivery");

  const rescheduled = pkg?.deliveryDate?.find((d) => d.type === "RDD");
  const scheduled = pkg?.deliveryDate?.find((d) => d.type === "SDD");
  const expectedDeliveryDate = ymdToIso((rescheduled ?? scheduled)?.date);

  const events: ScanEvent[] = (pkg?.activity ?? []).map((a) => ({
    occurredAt: activityTimestamp(a.date, a.time, now),
    location: [a.location?.address?.city, a.location?.address?.stateProvince].filter(Boolean).join(", ") || null,
    description: a.status?.description ?? "Update",
    rawStatus: a.status?.description ?? "",
  }));

  return { status, delivered, exception, outForDelivery, expectedDeliveryDate, events };
}

export function createUpsClient() {
  const clientId = config.ups.clientId;
  const clientSecret = config.ups.clientSecret;
  if (!clientId || !clientSecret) {
    throw new Error("UPS_CLIENT_ID / UPS_CLIENT_SECRET not set");
  }

  const host = config.ups.sandbox ? "https://wwwcie.ups.com" : "https://onlinetools.ups.com";
  const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");

  const token = new CachedToken(async () => {
    const json = await fetchJson<{ access_token: string; expires_in: string }>(
      `${host}/security/v1/oauth/token`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${basicAuth}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: "grant_type=client_credentials",
      },
      "UPS OAuth",
    );
    return { token: json.access_token, expiresInSec: Number(json.expires_in) };
  });

  async function fetchRaw(trackingNumber: string): Promise<UpsTrackResponse> {
    const accessToken = await token.get();
    return fetchJson<UpsTrackResponse>(
      `${host}/api/track/v1/details/${encodeURIComponent(trackingNumber)}`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          transId: randomUUID(),
          transactionSrc: "trackr",
        },
      },
      "UPS tracking request",
    );
  }

  return {
    carrier: "ups" as const,
    fetchRaw,
    async fetchStatus(trackingNumber: string): Promise<TrackingResult> {
      return parseUpsResponse(await fetchRaw(trackingNumber));
    },
  };
}
