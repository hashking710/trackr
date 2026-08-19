import type { PackageRow, Tier } from "./types.js";

export function isDelivered(pkg: PackageRow): boolean {
  return pkg.tier === "SETTLED" && (pkg.last_status ?? "").toLowerCase().includes("deliver");
}

/** Single source of truth for tier emoji — both tierEmoji() and
 * JOURNEY_STAGES read from this, so the journey bar and inline status
 * emoji can't visually drift apart from each other. SETTLED's is
 * overridden by tierEmoji() for the undelivered (exception) case. */
const TIER_EMOJI: Record<Tier, string> = {
  IN_TRANSIT: "📦",
  ETA_TODAY: "🚚",
  SETTLED: "✅",
  STALE: "⏳",
};

export function tierEmoji(pkg: PackageRow): string {
  if (pkg.tier === "SETTLED" && !isDelivered(pkg)) return "⚠️";
  return TIER_EMOJI[pkg.tier];
}

export function tierLabel(pkg: PackageRow): string {
  switch (pkg.tier) {
    case "IN_TRANSIT":
      return "In transit";
    case "ETA_TODAY":
      return "Arriving today";
    case "SETTLED":
      return isDelivered(pkg) ? "Delivered" : "Exception";
    case "STALE":
      return "No recent updates";
  }
}

export function carrierLabel(pkg: PackageRow): string {
  if (pkg.carrier) return pkg.carrier.toUpperCase();
  return pkg.client_source === "trackingmore" ? "Detecting…" : "Unknown";
}

/** Human-readable expected-delivery-date label (e.g. "Wed, Aug 20"), or null
 * if the carrier hasn't given one yet. Plain-text channels (iMessage) use
 * this directly; Discord instead renders its own native `<t:...:D>`
 * timestamp (see discord/format.ts) so it localizes per viewer. */
export function expectedDeliveryLabel(pkg: PackageRow): string | null {
  if (!pkg.expected_delivery_date) return null;
  const d = new Date(`${pkg.expected_delivery_date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return pkg.expected_delivery_date;
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(d);
}

/** The "happy path" journey — only meaningful when the package is actually
 * on it. STALE and undelivered-SETTLED (exceptions) branch off it entirely,
 * so callers should check those first rather than forcing them into a step.
 * Title-case labels (vs. tierLabel's sentence case) read better as a
 * compact stepper; emoji come from TIER_EMOJI so they can't drift from
 * tierEmoji()'s. */
export const JOURNEY_STAGES = [
  { tier: "IN_TRANSIT" as const, emoji: TIER_EMOJI.IN_TRANSIT, label: "In Transit" },
  { tier: "ETA_TODAY" as const, emoji: TIER_EMOJI.ETA_TODAY, label: "Arriving Today" },
  { tier: "SETTLED" as const, emoji: TIER_EMOJI.SETTLED, label: "Delivered" },
];

/** Plain-text journey bar for channels without markdown (iMessage). Discord
 * has its own richer version (strikethrough/bold) in discord/format.ts. */
export function progressBarText(pkg: PackageRow): string {
  if (pkg.tier === "STALE") return "⏳ No recent updates";
  if (pkg.tier === "SETTLED" && !isDelivered(pkg)) return "⚠️ Exception";

  const currentIndex = JOURNEY_STAGES.findIndex((s) => s.tier === pkg.tier);
  return JOURNEY_STAGES.map((s, i) => (i === currentIndex ? `[${s.emoji} ${s.label}]` : `${s.emoji} ${s.label}`)).join(" → ");
}
