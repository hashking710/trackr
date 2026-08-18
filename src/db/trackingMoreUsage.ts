import type { DatabaseSync } from "node:sqlite";

/**
 * NOTE: TrackingMore's support docs don't state whether the 50/month free
 * allotment resets on a fixed calendar date or a rolling window from
 * signup. This assumes calendar-month (UTC), which is the common case for
 * SaaS billing — if your account actually resets on a different day,
 * adjust getMonthKey() to match.
 */
export function getMonthKey(now: number): string {
  const d = new Date(now);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function getCreditsUsed(db: DatabaseSync, monthKey: string): number {
  const row = db.prepare("SELECT credits_used FROM trackingmore_usage WHERE month_key = ?").get(monthKey) as
    | { credits_used: number }
    | undefined;
  return row?.credits_used ?? 0;
}

export function incrementCreditsUsed(db: DatabaseSync, monthKey: string): void {
  db.prepare(`
    INSERT INTO trackingmore_usage (month_key, credits_used) VALUES (@monthKey, 1)
    ON CONFLICT (month_key) DO UPDATE SET credits_used = credits_used + 1
  `).run({ monthKey });
}
