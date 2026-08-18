/**
 * Adds a package to the real DB directly, bypassing Discord/iMessage — handy
 * for quick manual seeding/debugging without going through either bot.
 * Owner identity is a placeholder ("me"), so packages added this way aren't
 * reachable via /track commands from either channel.
 *
 * Usage:
 *   npm run add -- official <trackingNumber> <usps|ups|fedex> [label]
 *   npm run add -- trackingmore <trackingNumber> [courierCode] [--already-registered] [label]
 *
 * --already-registered: use when the number was already registered with
 * TrackingMore outside this DB (e.g. via `npm run track -- trackingmore ... --register`)
 * so the scheduler calls the free get endpoint instead of trying to
 * register (and spend a credit) again.
 */
import { openDb } from "../db/client.js";
import { addPackage, getPackage, markTrackingMoreRegistered } from "../db/packages.js";
import type { Carrier } from "../types.js";

const PLACEHOLDER_OWNER = { ownerChannel: "discord" as const, ownerRef: "me" };

function printUsage(): void {
  console.error("Usage: npm run add -- official <trackingNumber> <usps|ups|fedex> [label]");
  console.error("       npm run add -- trackingmore <trackingNumber> [courierCode] [--already-registered] [label]");
}

function main(): number {
  const [, , sourceArg, trackingNumber, ...rest] = process.argv;

  if (!sourceArg || !trackingNumber) {
    printUsage();
    return 1;
  }

  const db = openDb();

  if (sourceArg === "official") {
    const carrier = rest[0] as Carrier | undefined;
    if (!carrier || !["usps", "ups", "fedex"].includes(carrier)) {
      printUsage();
      return 1;
    }
    const label = rest[1];
    const pkg = addPackage(db, { trackingNumber, carrier, label, ...PLACEHOLDER_OWNER });
    console.log("Added:", pkg);
    return 0;
  }

  if (sourceArg === "trackingmore") {
    const alreadyRegistered = rest.includes("--already-registered");
    const positional = rest.filter((a) => !a.startsWith("--"));
    const courierCode = positional[0];
    const label = positional[1];

    const pkg = addPackage(db, {
      trackingNumber,
      clientSource: "trackingmore",
      carrier: courierCode,
      label,
      ...PLACEHOLDER_OWNER,
    });

    if (alreadyRegistered) {
      if (!courierCode) {
        console.error("--already-registered requires a courierCode argument");
        return 1;
      }
      markTrackingMoreRegistered(db, pkg.id, courierCode);
      console.log(
        "Added (marked already-registered, scheduler will use free get from now on):",
        getPackage(db, pkg.id),
      );
    } else {
      console.log("Added (scheduler will spend 1 TrackingMore credit on its next poll to register this):", pkg);
    }
    return 0;
  }

  printUsage();
  return 1;
}

process.exitCode = main();
