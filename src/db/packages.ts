import type { DatabaseSync } from "node:sqlite";
import type { Carrier, ClientSource, NotifyMode, OwnerChannel, PackageRow, Tier } from "../types.js";

export function addPackage(
  db: DatabaseSync,
  args: {
    trackingNumber: string;
    ownerChannel: OwnerChannel;
    ownerRef: string;
    label?: string;
    /** Official carrier API by default; pass "trackingmore" for the free-tier aggregator. */
    clientSource?: ClientSource;
    /** Required for client_source "official". Optional hint for "trackingmore" (auto-detected if omitted). */
    carrier?: Carrier | string;
    /** Defaults to "milestones" (tier transitions only) over "detailed" (every scan). */
    notifyMode?: NotifyMode;
  },
): PackageRow {
  const clientSource = args.clientSource ?? "official";
  if (clientSource === "official" && !args.carrier) {
    throw new Error('carrier is required when clientSource is "official"');
  }

  const now = Date.now();
  const stmt = db.prepare(`
    INSERT INTO packages
      (carrier, tracking_number, owner_channel, owner_ref, label, tier, next_poll_at, created_at, client_source, courier_code, notify_mode)
    VALUES
      (@carrier, @trackingNumber, @ownerChannel, @ownerRef, @label, 'IN_TRANSIT', @now, @now, @clientSource, @courierCode, @notifyMode)
  `);
  const info = stmt.run({
    carrier: args.carrier ?? null,
    trackingNumber: args.trackingNumber,
    ownerChannel: args.ownerChannel,
    ownerRef: args.ownerRef,
    label: args.label ?? null,
    now,
    clientSource,
    // For trackingmore packages, an explicit carrier hint doubles as the courier_code
    // until TrackingMore resolves/confirms it.
    courierCode: clientSource === "trackingmore" ? args.carrier ?? null : null,
    notifyMode: args.notifyMode ?? "milestones",
  });
  return getPackage(db, Number(info.lastInsertRowid))!;
}

export function setNotifyMode(db: DatabaseSync, id: number, notifyMode: NotifyMode): void {
  db.prepare("UPDATE packages SET notify_mode = ? WHERE id = ?").run(notifyMode, id);
}

export function getPackage(db: DatabaseSync, id: number): PackageRow | undefined {
  return db.prepare("SELECT * FROM packages WHERE id = ?").get(id) as PackageRow | undefined;
}

export function listPackages(
  db: DatabaseSync,
  ownerChannel: OwnerChannel,
  ownerRef: string,
): PackageRow[] {
  return db
    .prepare("SELECT * FROM packages WHERE owner_channel = ? AND owner_ref = ? ORDER BY created_at DESC")
    .all(ownerChannel, ownerRef) as unknown as PackageRow[];
}

export function removePackage(db: DatabaseSync, id: number): void {
  db.prepare("DELETE FROM packages WHERE id = ?").run(id);
}

export function getDuePackages(db: DatabaseSync, now: number): PackageRow[] {
  return db
    .prepare("SELECT * FROM packages WHERE polling_disabled = 0 AND next_poll_at <= ? ORDER BY next_poll_at ASC")
    .all(now) as unknown as PackageRow[];
}

export function getActivePackages(db: DatabaseSync): PackageRow[] {
  return db.prepare("SELECT * FROM packages WHERE polling_disabled = 0").all() as unknown as PackageRow[];
}

export function setNextPollAt(db: DatabaseSync, id: number, nextPollAtMs: number): void {
  db.prepare("UPDATE packages SET next_poll_at = ? WHERE id = ?").run(nextPollAtMs, id);
}

/** Marks a trackingmore-sourced package as registered (credit spent) and fills in the resolved courier. */
export function markTrackingMoreRegistered(db: DatabaseSync, id: number, resolvedCourierCode: string): void {
  db.prepare(`
    UPDATE packages SET trackingmore_registered = 1, courier_code = @resolvedCourierCode, carrier = @resolvedCourierCode
    WHERE id = @id
  `).run({ id, resolvedCourierCode });
}

export function updateAfterPoll(
  db: DatabaseSync,
  id: number,
  fields: {
    tier: Tier;
    nextPollAt: number | null;
    expectedDeliveryDate: string | null;
    lastStatus: string;
    lastScanAt: number | null;
    settledAt: number | null;
    pollingDisabled: boolean;
  },
): void {
  db.prepare(`
    UPDATE packages SET
      tier = @tier,
      next_poll_at = @nextPollAt,
      expected_delivery_date = @expectedDeliveryDate,
      last_status = @lastStatus,
      last_scan_at = @lastScanAt,
      settled_at = @settledAt,
      polling_disabled = @pollingDisabled
    WHERE id = @id
  `).run({
    id,
    tier: fields.tier,
    // next_poll_at is NOT NULL in the schema; when polling is disabled we
    // just push it far into the future rather than storing NULL.
    nextPollAt: fields.nextPollAt ?? Number.MAX_SAFE_INTEGER,
    expectedDeliveryDate: fields.expectedDeliveryDate,
    lastStatus: fields.lastStatus,
    lastScanAt: fields.lastScanAt,
    settledAt: fields.settledAt,
    pollingDisabled: fields.pollingDisabled ? 1 : 0,
  });
}
