import type { DatabaseSync } from "node:sqlite";
import { addPackage, getPackage } from "./db/packages.js";
import { getCreditsUsed, getMonthKey } from "./db/trackingMoreUsage.js";
import { registeredCarriers } from "./carriers/registry.js";
import { config } from "./config.js";
import type { Scheduler } from "./scheduler/scheduler.js";
import type { Carrier, NotifyMode, OwnerChannel, PackageRow } from "./types.js";

export interface AddPackageArgs {
  trackingNumber: string;
  ownerChannel: OwnerChannel;
  ownerRef: string;
  label?: string;
  notifyMode?: NotifyMode;
  carrier?: Carrier;
}

export interface AddPackageOutcome {
  pkg: PackageRow;
  useOfficial: boolean;
  credits?: { used: number; limit: number };
  hint?: string;
}

export interface AddPackageError {
  error: string;
}

/**
 * Shared by the Discord and iMessage "add" handlers — the add/credit/hint
 * logic must behave identically across channels, and previously didn't
 * (copy-pasted separately, wording had already drifted). Registers the
 * package, triggers an immediate first check (so the caller doesn't have to
 * wait out the scheduler's tick interval to see real status), and works out
 * the TrackingMore credit-usage hint when applicable. Presentation (embed vs
 * plain text) stays entirely with the caller.
 */
export async function addAndCheckPackage(
  db: DatabaseSync,
  scheduler: Scheduler,
  args: AddPackageArgs,
): Promise<AddPackageOutcome | AddPackageError> {
  const useOfficial = args.carrier !== undefined && registeredCarriers().includes(args.carrier);

  let pkg: PackageRow;
  try {
    pkg = addPackage(db, {
      trackingNumber: args.trackingNumber,
      ownerChannel: args.ownerChannel,
      ownerRef: args.ownerRef,
      label: args.label,
      notifyMode: args.notifyMode,
      clientSource: useOfficial ? "official" : "trackingmore",
      carrier: useOfficial ? args.carrier! : args.carrier,
    });
  } catch {
    return { error: `You may already be tracking ${args.trackingNumber}.` };
  }

  await scheduler.pollNow(pkg.id);
  pkg = getPackage(db, pkg.id)!;

  if (useOfficial) return { pkg, useOfficial };

  const monthKey = getMonthKey(Date.now());
  const used = getCreditsUsed(db, monthKey);
  const limit = config.trackingmore.monthlyCreditLimit;
  const hint = args.carrier
    ? `Used ${args.carrier.toUpperCase()} as a hint since no official API key is configured for it.`
    : "Auto-detected carrier via TrackingMore.";

  return { pkg, useOfficial, credits: { used, limit }, hint };
}

export function isOwnedBy(pkg: PackageRow | undefined, channel: OwnerChannel, ref: string): boolean {
  return !!pkg && pkg.owner_channel === channel && pkg.owner_ref === ref;
}
