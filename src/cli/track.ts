/**
 * Manual end-to-end test for a single carrier client, no DB/scheduler involved.
 * Usage:
 *   npm run track -- <usps|ups|fedex> <trackingNumber>
 *   npm run track -- trackingmore <trackingNumber> [courierCode] [--register]
 *
 * Prints raw JSON next to the parsed result, so you can immediately see if a
 * field name in carriers/<carrier>.ts needs adjusting.
 *
 * NOTE on trackingmore: without --register this only calls the free
 * detectCourier endpoint. With --register it calls trackings/create, which
 * spends 1 real credit against your 50/month free-tier budget (only do this
 * once you're ready — see carriers/trackingmore.ts for why).
 */
import { createUspsClient } from "../carriers/usps.js";
import { createUpsClient } from "../carriers/ups.js";
import { createFedexClient } from "../carriers/fedex.js";
import { createTrackingMoreClient } from "../carriers/trackingmore.js";
import type { Carrier } from "../types.js";

interface DebugClient {
  carrier: Carrier;
  fetchRaw(trackingNumber: string): Promise<unknown>;
  fetchStatus(trackingNumber: string): Promise<unknown>;
}

const officialFactories: Record<Carrier, () => DebugClient> = {
  usps: createUspsClient as unknown as () => DebugClient,
  ups: createUpsClient as unknown as () => DebugClient,
  fedex: createFedexClient as unknown as () => DebugClient,
};

function printUsage(): void {
  console.error("Usage: npm run track -- <usps|ups|fedex> <trackingNumber>");
  console.error("       npm run track -- trackingmore <trackingNumber> [courierCode] [--register]");
}

async function main(): Promise<number> {
  const [, , carrierArg, trackingNumber, ...rest] = process.argv;

  if (!carrierArg || !trackingNumber) {
    printUsage();
    return 1;
  }

  if (carrierArg === "trackingmore") {
    const shouldRegister = rest.includes("--register");
    const shouldGet = rest.includes("--get");
    const courierCode = rest.find((a) => !a.startsWith("--"));
    const client = createTrackingMoreClient();

    if (shouldGet) {
      if (!courierCode) {
        console.error("--get requires a courierCode: npm run track -- trackingmore <number> <courierCode> --get");
        return 1;
      }
      const { result, raw } = await client.getTrackingResult(trackingNumber, courierCode);
      console.log("=== raw response (free) ===");
      console.log(JSON.stringify(raw, null, 2));
      console.log("\n=== parsed TrackingResult ===");
      console.log(JSON.stringify(result, null, 2));
      return 0;
    }

    if (!shouldRegister) {
      console.log("(pass --register to actually call trackings/create — that spends 1 real credit)");
      const guess = await client.detectCourier(trackingNumber);
      console.log("=== detected courier (free) ===");
      console.log(guess ?? "(no match)");
      return 0;
    }

    console.log("Registering with TrackingMore — this spends 1 credit if not already registered...");
    const { result, courierCode: resolved, raw } = await client.registerTracking(trackingNumber, courierCode);
    console.log(`=== raw response (courier=${resolved}) ===`);
    console.log(JSON.stringify(raw, null, 2));
    console.log("\n=== parsed TrackingResult ===");
    console.log(JSON.stringify(result, null, 2));
    return 0;
  }

  if (!(carrierArg in officialFactories)) {
    printUsage();
    return 1;
  }

  const client = officialFactories[carrierArg as Carrier]();

  const raw = await client.fetchRaw(trackingNumber);
  console.log("=== raw carrier response ===");
  console.log(JSON.stringify(raw, null, 2));

  const parsed = await client.fetchStatus(trackingNumber);
  console.log("\n=== parsed TrackingResult ===");
  console.log(JSON.stringify(parsed, null, 2));
  return 0;
}

process.exitCode = await main();
