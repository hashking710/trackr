import type { DatabaseSync } from "node:sqlite";
import { getDuePackages, getPackage, markTrackingMoreRegistered, updateAfterPoll } from "../db/packages.js";
import { insertNewScanEvents } from "../db/scanEvents.js";
import { getCreditsUsed, getMonthKey, incrementCreditsUsed } from "../db/trackingMoreUsage.js";
import { getCarrierClient, getTrackingMoreClient } from "../carriers/registry.js";
import { config } from "../config.js";
import type { Carrier, PackageRow, ScanEvent, TrackingResult } from "../types.js";
import { evaluateTier, nextPollAt } from "./tiers.js";
import { StaggeredQueue } from "./queue.js";

export interface SchedulerOptions {
  tickMs: number;
  staggerMinMs?: number;
  staggerMaxMs?: number;
  onNewEvents?: (pkg: PackageRow, events: ScanEvent[], isMilestone: boolean) => void;
}

export class Scheduler {
  private queue: StaggeredQueue;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private db: DatabaseSync, private opts: SchedulerOptions) {
    this.queue = new StaggeredQueue({
      minDelayMs: opts.staggerMinMs ?? 5_000,
      maxDelayMs: opts.staggerMaxMs ?? 20_000,
    });
  }

  start(): void {
    this.tick();
    this.timer = setInterval(() => this.tick(), this.opts.tickMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Polls one package immediately, outside the normal tick/stagger queue —
   * used right after /track add so the user sees real status instead of
   * waiting up to tickMs for the next scheduled sweep. */
  async pollNow(id: number): Promise<void> {
    const pkg = getPackage(this.db, id);
    if (!pkg) return;
    await this.pollPackage(pkg);
  }

  private tick(): void {
    const due = getDuePackages(this.db, Date.now());
    for (const pkg of due) {
      this.queue.enqueue(() => this.pollPackage(pkg));
    }
  }

  /** Routes to the official carrier client, or the TrackingMore aggregator
   * (register-once-then-free-forever, gated by the monthly credit budget). */
  private async fetchResult(pkg: PackageRow): Promise<TrackingResult> {
    if (pkg.client_source === "trackingmore") {
      const client = getTrackingMoreClient();

      if (!pkg.trackingmore_registered) {
        const monthKey = getMonthKey(Date.now());
        const used = getCreditsUsed(this.db, monthKey);
        if (used >= config.trackingmore.monthlyCreditLimit) {
          throw new Error(
            `TrackingMore monthly credit limit reached (${used}/${config.trackingmore.monthlyCreditLimit}); will retry once credits reset`,
          );
        }
        const { result, courierCode, creditSpent } = await client.registerTracking(pkg.tracking_number, pkg.courier_code);
        if (creditSpent) incrementCreditsUsed(this.db, monthKey);
        markTrackingMoreRegistered(this.db, pkg.id, courierCode);
        return result;
      }

      return (await client.getTrackingResult(pkg.tracking_number, pkg.courier_code!)).result;
    }

    const client = getCarrierClient(pkg.carrier as Carrier);
    return client.fetchStatus(pkg.tracking_number);
  }

  private async pollPackage(pkg: PackageRow): Promise<void> {
    let result: TrackingResult;
    try {
      result = await this.fetchResult(pkg);
    } catch (err) {
      console.error(
        `[scheduler] poll failed for package ${pkg.id} (${pkg.client_source}:${pkg.carrier ?? "?"} ${pkg.tracking_number}):`,
        err,
      );
      // Keep the existing tier but still push next_poll_at out, so a failing
      // endpoint doesn't get retried on every scheduler tick.
      updateAfterPoll(this.db, pkg.id, {
        tier: pkg.tier,
        nextPollAt: nextPollAt(pkg.tier, Date.now()),
        expectedDeliveryDate: pkg.expected_delivery_date,
        lastStatus: pkg.last_status ?? "unknown",
        lastScanAt: pkg.last_scan_at,
        settledAt: pkg.settled_at,
        pollingDisabled: false,
      });
      return;
    }

    const now = Date.now();
    const decision = evaluateTier(
      { previousTier: pkg.tier, settledAt: pkg.settled_at, lastScanAt: pkg.last_scan_at },
      result,
      now,
    );

    updateAfterPoll(this.db, pkg.id, {
      tier: decision.tier,
      nextPollAt: decision.nextPollAt,
      expectedDeliveryDate: result.expectedDeliveryDate,
      lastStatus: result.status,
      lastScanAt: decision.lastScanAt,
      settledAt: decision.settledAt,
      pollingDisabled: decision.pollingDisabled,
    });

    const newEvents = insertNewScanEvents(this.db, pkg.id, result.events);
    if (newEvents.length > 0) {
      const updated = getPackage(this.db, pkg.id)!;
      // A tier transition is always a milestone; so is the very first time a
      // package gets any real status at all — otherwise a package stuck
      // without data for a while (e.g. after a retried failure) silently
      // resolves with no notification, which reads as "nothing happened".
      const tierChanged = decision.tier !== pkg.tier;
      const firstStatus = pkg.last_status === null;
      this.opts.onNewEvents?.(updated, newEvents, tierChanged || firstStatus);
    }
  }
}
