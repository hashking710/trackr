export type Tier = "IN_TRANSIT" | "ETA_TODAY" | "SETTLED" | "STALE";

/** Carriers with a direct official-API client. TrackingMore covers far more
 * couriers than this via its own courier_code strings (see ClientSource). */
export type Carrier = "usps" | "ups" | "fedex";

export type OwnerChannel = "discord" | "imessage";

/** Which backend services a package: a direct official carrier API, or the
 * TrackingMore aggregator (free tier, budget-limited on new registrations). */
export type ClientSource = "official" | "trackingmore";

/** How chatty notifications are for a package: only tier transitions
 * (in transit -> out for delivery -> delivered), or every new scan event
 * including intermediate facility-to-facility transit. */
export type NotifyMode = "milestones" | "detailed";

export interface PackageRow {
  id: number;
  /** Null for trackingmore-sourced packages until TrackingMore auto-detects it. */
  carrier: string | null;
  tracking_number: string;
  owner_channel: OwnerChannel;
  owner_ref: string;
  label: string | null;
  tier: Tier;
  next_poll_at: number;
  expected_delivery_date: string | null;
  last_status: string | null;
  last_scan_at: number | null;
  settled_at: number | null;
  polling_disabled: number;
  created_at: number;
  client_source: ClientSource;
  /** TrackingMore's courier code; null until known. */
  courier_code: string | null;
  /** 0/1 — whether a TrackingMore registration credit has already been spent on this package. */
  trackingmore_registered: number;
  notify_mode: NotifyMode;
}

export interface ScanEvent {
  occurredAt: number;
  location: string | null;
  description: string;
  rawStatus: string;
}

/** What a carrier API client returns for one tracking number. */
export interface TrackingResult {
  /** Free-text status straight from the carrier, e.g. "Out for Delivery". */
  status: string;
  /** True once the carrier confirms delivery. */
  delivered: boolean;
  /** True for delayed/returned/held/undeliverable-type terminal-ish states. */
  exception: boolean;
  /** True when the carrier's own data says "out for delivery" today. */
  outForDelivery: boolean;
  /** ISO date (YYYY-MM-DD) if the carrier gives one, else null. */
  expectedDeliveryDate: string | null;
  /** Newest-first or any order; the caller dedupes against stored events. */
  events: ScanEvent[];
}

export interface TrackingClient {
  carrier: Carrier;
  fetchStatus(trackingNumber: string): Promise<TrackingResult>;
}
