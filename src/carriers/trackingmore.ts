import { config } from "../config.js";
import type { ScanEvent, TrackingResult } from "../types.js";

/**
 * TrackingMore (trackingmore.com) — carrier-agnostic tracking aggregator.
 * Free tier: 50 registration credits/month. Per their billing docs, a
 * credit is spent only on `trackings/create` (registering a new
 * tracking_number+courier_code pair); `trackings/get` is free forever
 * after that, however often you call it. Re-creating a deleted tracking,
 * or the same number under a different courier, spends another credit —
 * so callers MUST track `trackingmore_registered` per package and never
 * call registerTracking() twice for the same one.
 *
 * Field names in parseTrackingMoreResult are best-effort — TrackingMore's
 * full reference is a JS-rendered docs site I couldn't get exact example
 * JSON from. Run `npm run track trackingmore <number> [courierCode]` once
 * you have an API key; it prints raw JSON next to the parsed result so any
 * mismatch is easy to spot and fix here.
 */

const BASE_URL = "https://api.trackingmore.com/v4";

interface TrackingMoreEnvelope<T> {
  meta?: { code?: number; message?: string };
  data?: T;
}

interface TrackingMoreCheckpoint {
  checkpoint_date?: string;
  Date?: string;
  date?: string;
  tracking_detail?: string;
  StatusDescription?: string;
  details?: string;
  Details?: string;
  location?: string;
  Location?: string;
  city?: string;
  state?: string;
  country?: string;
  checkpoint_delivery_status?: string;
  checkpoint_status?: string;
  substatus?: string;
}

interface TrackingMoreMilestoneDates {
  outfordelivery_date?: string | null;
  delivery_date?: string | null;
}

interface TrackingMoreLegInfo {
  trackinfo?: TrackingMoreCheckpoint[];
  milestone_date?: TrackingMoreMilestoneDates;
}

interface TrackingMoreTrackingData {
  courier_code?: string;
  delivery_status?: string;
  status?: string;
  substatus?: string;
  scheduled_delivery_date?: string;
  expected_delivery_date?: string;
  origin_info?: TrackingMoreLegInfo;
  destination_info?: TrackingMoreLegInfo;
  trackinfo?: TrackingMoreCheckpoint[];
}

interface TrackingMoreCourierGuess {
  courier_code: string;
}

function firstDefined<T>(...vals: (T | undefined | null)[]): T | undefined {
  return vals.find((v) => v !== undefined && v !== null && v !== "") as T | undefined;
}

/** TrackingMore's own error code (body.meta.code), distinct from the HTTP status, so
 * callers can react to specific conditions (e.g. 4101 "already exists") without
 * parsing English error text. */
export class TrackingMoreApiError extends Error {
  constructor(public code: number, message: string) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit): Promise<T> {
  const apiKey = config.trackingmore.apiKey;
  if (!apiKey) throw new Error("TRACKINGMORE_API_KEY not set");

  const res = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: {
      "Tracking-Api-Key": apiKey,
      "Content-Type": "application/json",
      ...init.headers,
    },
  });

  const text = await res.text();
  let body: TrackingMoreEnvelope<T>;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`TrackingMore request failed: ${res.status} ${text}`);
  }

  if (!res.ok || (body.meta?.code && body.meta.code >= 300)) {
    throw new TrackingMoreApiError(body.meta?.code ?? res.status, body.meta?.message ?? text);
  }
  if (body.data === undefined) throw new Error("TrackingMore response missing data field");
  return body.data;
}

export function parseTrackingMoreResult(data: TrackingMoreTrackingData, now = Date.now()): TrackingResult {
  const checkpoints = [
    ...(data.origin_info?.trackinfo ?? []),
    ...(data.destination_info?.trackinfo ?? []),
    ...(data.trackinfo ?? []),
  ];

  const events: ScanEvent[] = checkpoints.map((c) => {
    const raw = firstDefined(c.checkpoint_date, c.Date, c.date);
    const parsed = raw ? Date.parse(raw) : NaN;
    const description =
      firstDefined(c.tracking_detail, c.StatusDescription, c.Details, c.details, c.checkpoint_delivery_status) ??
      "Update";
    const location = firstDefined(c.location, c.Location, [c.city, c.state, c.country].filter(Boolean).join(", "));
    return {
      occurredAt: Number.isNaN(parsed) ? now : parsed,
      location: location || null,
      description,
      rawStatus: firstDefined(c.checkpoint_delivery_status, c.checkpoint_status, c.substatus) ?? "",
    };
  });

  const latestEvent = events.reduce<ScanEvent | null>(
    (latest, e) => (!latest || e.occurredAt > latest.occurredAt ? e : latest),
    null,
  );

  const deliveryStatus = (firstDefined(data.delivery_status, data.status) ?? "").toLowerCase();
  const latestText = (latestEvent?.description ?? "").toLowerCase();
  // milestone_date gives explicit delivered/out-for-delivery timestamps when present,
  // which is more reliable than text-matching the delivery_status bucket or checkpoint text.
  const milestones = data.origin_info?.milestone_date ?? data.destination_info?.milestone_date;

  const delivered = deliveryStatus === "delivered" || !!milestones?.delivery_date;
  const exception = ["exception", "undelivered", "expired"].includes(deliveryStatus);
  const outForDelivery =
    (!!milestones?.outfordelivery_date && !milestones?.delivery_date) ||
    deliveryStatus.includes("out for delivery") ||
    latestText.includes("out for delivery");

  const expectedDeliveryDate =
    (firstDefined(data.scheduled_delivery_date, data.expected_delivery_date) ?? "").slice(0, 10) || null;

  // Prefer the latest checkpoint's own text, then the friendly delivery_status
  // bucket ("pending"/"transit"/"delivered"), then the terse substatus code
  // ("pending001") as a last resort.
  const status = firstDefined(latestEvent?.description, data.delivery_status, data.status, data.substatus) ?? "Unknown";

  return { status, delivered, exception, outForDelivery, expectedDeliveryDate, events };
}

export function createTrackingMoreClient() {
  if (!config.trackingmore.apiKey) {
    throw new Error("TRACKINGMORE_API_KEY not set");
  }

  async function detectCourier(trackingNumber: string): Promise<string | null> {
    const guesses = await request<TrackingMoreCourierGuess[]>("/couriers/detect", {
      method: "POST",
      body: JSON.stringify({ tracking_number: trackingNumber }),
    });
    return guesses[0]?.courier_code ?? null;
  }

  /**
   * Spends 1 credit — except when TrackingMore already has this
   * tracking_number+courier_code registered (code 4101), which can happen
   * whenever our local record of "registered" doesn't match theirs: e.g.
   * the package was removed and re-added locally (new row, fresh
   * trackingmore_registered=0) but never deleted on TrackingMore's side.
   * In that case no credit is spent; this falls back to a free get instead.
   */
  async function registerTracking(
    trackingNumber: string,
    courierCodeHint?: string | null,
  ): Promise<{ result: TrackingResult; courierCode: string; raw: unknown; creditSpent: boolean }> {
    const courierCode = courierCodeHint ?? (await detectCourier(trackingNumber));
    if (!courierCode) {
      throw new Error(`TrackingMore couldn't detect a courier for ${trackingNumber}; specify one explicitly`);
    }

    try {
      const data = await request<TrackingMoreTrackingData>("/trackings/create", {
        method: "POST",
        body: JSON.stringify({ tracking_number: trackingNumber, courier_code: courierCode }),
      });
      return { result: parseTrackingMoreResult(data), courierCode: data.courier_code ?? courierCode, raw: data, creditSpent: true };
    } catch (err) {
      if (err instanceof TrackingMoreApiError && err.code === 4101) {
        const { result, raw } = await getTrackingResult(trackingNumber, courierCode);
        return { result, courierCode, raw, creditSpent: false };
      }
      throw err;
    }
  }

  /** Free — call as often as your polling tier wants, only after registerTracking has run once. */
  async function getTrackingResult(
    trackingNumber: string,
    courierCode: string,
  ): Promise<{ result: TrackingResult; raw: unknown }> {
    const params = new URLSearchParams({ tracking_numbers: trackingNumber, courier_code: courierCode });
    const data = await request<TrackingMoreTrackingData[]>(`/trackings/get?${params}`, { method: "GET" });
    if (!data[0]) throw new Error(`TrackingMore has no data for ${trackingNumber} yet`);
    return { result: parseTrackingMoreResult(data[0]), raw: data[0] };
  }

  return { detectCourier, registerTracking, getTrackingResult };
}
