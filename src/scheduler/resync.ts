import type { DatabaseSync } from "node:sqlite";
import { getActivePackages, setNextPollAt } from "../db/packages.js";
import { nextPollAt } from "./tiers.js";

/**
 * Re-applies the current cadence config (TIER_*_HOURS, day/night window,
 * etc.) to already-scheduled packages, so tuning it takes effect
 * immediately on the next restart instead of only for checks scheduled
 * from that point forward. Runs once at startup — safe to run every boot:
 * it only ever pulls an already-future check earlier, never later than
 * what was already promised, and never touches packages that are already
 * due (those just get picked up by the normal tick, unaffected).
 */
export function resyncSchedule(db: DatabaseSync): number {
  const now = Date.now();
  let changed = 0;
  for (const pkg of getActivePackages(db)) {
    if (pkg.next_poll_at <= now) continue;
    const recomputed = nextPollAt(pkg.tier, now);
    if (recomputed < pkg.next_poll_at) {
      setNextPollAt(db, pkg.id, recomputed);
      changed++;
    }
  }
  return changed;
}
