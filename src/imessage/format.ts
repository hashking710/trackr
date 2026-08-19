import type { PackageRow, ScanEvent } from "../types.js";
import { expectedDeliveryLabel, tierEmoji, tierLabel } from "../formatting.js";

export function buildNotificationText(pkg: PackageRow, events: ScanEvent[]): string {
  const label = pkg.label ? `"${pkg.label}" ` : "";
  const header = `${tierEmoji(pkg)} ${label}${(pkg.carrier ?? "").toUpperCase()} ${pkg.tracking_number}`;
  const eta = expectedDeliveryLabel(pkg);
  const etaLine = eta ? `\nExpected: ${eta}` : "";

  if (pkg.notify_mode === "detailed") {
    const scans = events.map((e) => `${e.description}${e.location ? ` (${e.location})` : ""}`).join("\n");
    return `${header}:\n${scans}${etaLine}`;
  }
  return `${header}: ${pkg.last_status ?? "status updated"} (${tierLabel(pkg)})${etaLine}`;
}
