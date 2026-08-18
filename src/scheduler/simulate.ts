/**
 * Fast-forward simulation of the tiering state machine, with no DB or real
 * carrier client involved. Lets you eyeball that cadence/jitter/transitions
 * behave as intended without waiting through actual 6-8h windows.
 *
 * Run with: npm run sim
 */
import { evaluateTier, localDateString, type TierInput } from "./tiers.js";
import type { TrackingResult } from "../types.js";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

function fmtDelta(ms: number): string {
  const hours = ms / HOUR;
  return hours < 48 ? `${hours.toFixed(2)}h` : `${(hours / 24).toFixed(2)}d`;
}

function fmtClock(ms: number): string {
  return new Date(ms).toISOString();
}

function runScenario(name: string, steps: (now: number) => TrackingResult | null): void {
  console.log(`\n=== ${name} ===`);

  let now = Date.now();
  let state: TierInput = { previousTier: null, settledAt: null, lastScanAt: null };
  let i = 0;

  while (true) {
    const result = steps(now);
    if (result === null) break;

    const decision = evaluateTier(state, result, now);
    const delta = decision.nextPollAt !== null ? decision.nextPollAt - now : null;

    console.log(
      `[${i}] ${fmtClock(now)}  status="${result.status}"` +
        `  -> tier=${decision.tier}` +
        (delta !== null ? `  next in ${fmtDelta(delta)}` : `  polling disabled`),
    );

    state = { previousTier: decision.tier, settledAt: decision.settledAt, lastScanAt: decision.lastScanAt };
    if (decision.nextPollAt === null) break;
    now = decision.nextPollAt;
    i++;
    if (i > 40) {
      console.log("(stopping, too many steps)");
      break;
    }
  }
}

// Scenario 1: normal life cycle — in transit for a while, ETA appears today,
// out for delivery, delivered, then a couple correction-scan polls, then stop.
{
  let step = 0;
  runScenario("normal delivery", (now) => {
    step++;
    const today = localDateString(now);
    if (step <= 3) {
      return { status: "In Transit", delivered: false, exception: false, outForDelivery: false, expectedDeliveryDate: null, events: [{ occurredAt: now, location: "Hub", description: "In transit", rawStatus: "in_transit" }] };
    }
    if (step === 4) {
      return { status: "Departed facility, arriving today", delivered: false, exception: false, outForDelivery: false, expectedDeliveryDate: today, events: [{ occurredAt: now, location: "Hub", description: "Departed facility", rawStatus: "in_transit" }] };
    }
    if (step === 5) {
      return { status: "Out for Delivery", delivered: false, exception: false, outForDelivery: true, expectedDeliveryDate: today, events: [{ occurredAt: now, location: "Local facility", description: "Out for delivery", rawStatus: "out_for_delivery" }] };
    }
    if (step === 6) {
      return { status: "Delivered", delivered: true, exception: false, outForDelivery: false, expectedDeliveryDate: today, events: [{ occurredAt: now, location: "Front door", description: "Delivered", rawStatus: "delivered" }] };
    }
    if (step <= 9) {
      // correction-scan window: same delivered result, no new events
      return { status: "Delivered", delivered: true, exception: false, outForDelivery: false, expectedDeliveryDate: today, events: [] };
    }
    return null; // let the tier logic itself decide to disable polling
  });
}

// Scenario 2: package goes quiet for 5+ days without ever getting an ETA.
{
  let step = 0;
  runScenario("goes stale", (now) => {
    step++;
    if (step === 1) {
      return { status: "In Transit", delivered: false, exception: false, outForDelivery: false, expectedDeliveryDate: null, events: [{ occurredAt: now, location: "Hub", description: "In transit", rawStatus: "in_transit" }] };
    }
    if (step <= 22) {
      // no new scans at all — carrier page just keeps showing the same last event
      return { status: "In Transit", delivered: false, exception: false, outForDelivery: false, expectedDeliveryDate: null, events: [] };
    }
    return null;
  });
}
