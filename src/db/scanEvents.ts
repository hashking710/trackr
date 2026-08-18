import type { DatabaseSync } from "node:sqlite";
import type { ScanEvent } from "../types.js";

/** Inserts events not already stored for this package, returns the ones that were new. */
export function insertNewScanEvents(
  db: DatabaseSync,
  packageId: number,
  events: ScanEvent[],
): ScanEvent[] {
  if (events.length === 0) return [];

  const existing = new Set(
    (db.prepare("SELECT occurred_at, description FROM scan_events WHERE package_id = ?").all(packageId) as {
      occurred_at: number;
      description: string;
    }[]).map((r) => `${r.occurred_at}::${r.description}`),
  );

  const insert = db.prepare(`
    INSERT INTO scan_events (package_id, occurred_at, location, description, raw_status, recorded_at)
    VALUES (@packageId, @occurredAt, @location, @description, @rawStatus, @recordedAt)
  `);

  const now = Date.now();
  const fresh: ScanEvent[] = [];
  for (const event of events) {
    const key = `${event.occurredAt}::${event.description}`;
    if (existing.has(key)) continue;
    insert.run({
      packageId,
      occurredAt: event.occurredAt,
      location: event.location,
      description: event.description,
      rawStatus: event.rawStatus,
      recordedAt: now,
    });
    fresh.push(event);
  }
  return fresh;
}

export function getRecentScanEvents(db: DatabaseSync, packageId: number, limit: number): ScanEvent[] {
  const rows = db
    .prepare("SELECT occurred_at, location, description, raw_status FROM scan_events WHERE package_id = ? ORDER BY occurred_at DESC LIMIT ?")
    .all(packageId, limit) as { occurred_at: number; location: string | null; description: string; raw_status: string }[];
  return rows.map((r) => ({
    occurredAt: r.occurred_at,
    location: r.location,
    description: r.description,
    rawStatus: r.raw_status,
  }));
}
