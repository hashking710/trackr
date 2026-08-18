import type { PackageRow, ScanEvent } from "../types.js";
import { tierEmoji, tierLabel } from "../formatting.js";

export function buildNotificationText(pkg: PackageRow, events: ScanEvent[]): string {
  const label = pkg.label ? `"${pkg.label}" ` : "";
  const header = `${tierEmoji(pkg)} ${label}${(pkg.carrier ?? "").toUpperCase()} ${pkg.tracking_number}`;

  if (pkg.notify_mode === "detailed") {
    const scans = events.map((e) => `${e.description}${e.location ? ` (${e.location})` : ""}`).join("\n");
    return `${header}:\n${scans}`;
  }
  return `${header}: ${pkg.last_status ?? "status updated"} (${tierLabel(pkg)})`;
}
