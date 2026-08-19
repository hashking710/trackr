import type { DatabaseSync } from "node:sqlite";
import { getPackage, listPackages, removePackage, setNotifyMode } from "../db/packages.js";
import { getRecentScanEvents } from "../db/scanEvents.js";
import { addAndCheckPackage, isOwnedBy } from "../packageActions.js";
import { carrierLabel, expectedDeliveryLabel, progressBarText, tierEmoji } from "../formatting.js";
import type { Scheduler } from "../scheduler/scheduler.js";
import type { AddCommand } from "./commands.js";
import type { NotifyMode, PackageRow } from "../types.js";

function summaryLine(p: PackageRow): string {
  const label = p.label ? ` "${p.label}"` : "";
  const eta = expectedDeliveryLabel(p);
  return [
    `${tierEmoji(p)} #${p.id}${label} — ${carrierLabel(p)} ${p.tracking_number}`,
    `${p.last_status ?? "No status yet"} · updates: ${p.notify_mode}`,
    eta ? `Expected: ${eta}` : undefined,
  ]
    .filter((l): l is string => l !== undefined)
    .join("\n");
}

export async function handleAdd(db: DatabaseSync, chatGuid: string, cmd: AddCommand, scheduler: Scheduler): Promise<string> {
  const outcome = await addAndCheckPackage(db, scheduler, {
    trackingNumber: cmd.trackingNumber,
    ownerChannel: "imessage",
    ownerRef: chatGuid,
    label: cmd.label,
    notifyMode: cmd.notifyMode,
    carrier: cmd.carrier,
  });

  if ("error" in outcome) return `Couldn't add that package — ${outcome.error}`;

  const { pkg } = outcome;
  const eta = expectedDeliveryLabel(pkg);
  const lines = [
    `✅ Now tracking #${pkg.id}${pkg.label ? ` "${pkg.label}"` : ""}`,
    `${carrierLabel(pkg)} ${pkg.tracking_number}`,
    pkg.last_status ?? "Checking…",
    progressBarText(pkg),
    eta ? `Expected: ${eta}` : undefined,
    `Updates: ${pkg.notify_mode}`,
  ].filter((l): l is string => l !== undefined);
  if (outcome.credits) {
    lines.push(`${outcome.hint} Credits: ${outcome.credits.used}/${outcome.credits.limit} used this month.`);
  }
  return lines.join("\n");
}

export function handleList(db: DatabaseSync, chatGuid: string): string {
  const packages = listPackages(db, "imessage", chatGuid);
  if (packages.length === 0) return 'You\'re not tracking any packages yet. Text "add <trackingNumber>" to start.';

  return packages.map(summaryLine).join("\n\n");
}

export function handleRemove(db: DatabaseSync, chatGuid: string, id: number): string {
  const pkg = getPackage(db, id);
  if (!isOwnedBy(pkg, "imessage", chatGuid)) return `No package #${id} found.`;
  removePackage(db, id);
  return `Stopped tracking #${id}.`;
}

export function handleStatus(db: DatabaseSync, chatGuid: string, id: number): string {
  const pkg = getPackage(db, id);
  if (!isOwnedBy(pkg, "imessage", chatGuid)) return `No package #${id} found.`;

  const events = getRecentScanEvents(db, id, 5);
  const eta = expectedDeliveryLabel(pkg!);
  const lines = [
    `${tierEmoji(pkg!)} #${pkg!.id} ${pkg!.label ? `"${pkg!.label}" ` : ""}— ${carrierLabel(pkg!)} ${pkg!.tracking_number}`,
    progressBarText(pkg!),
    `${pkg!.last_status ?? "No status yet"} · updates: ${pkg!.notify_mode}`,
    eta ? `Expected delivery: ${eta}` : undefined,
    "",
    "Recent scans:",
    ...(events.length
      ? events.map((e) => `• ${new Date(e.occurredAt).toLocaleString()} — ${e.description}${e.location ? ` (${e.location})` : ""}`)
      : ["(none yet)"]),
  ].filter((l): l is string => l !== undefined);

  return lines.join("\n");
}

export function handleNotify(db: DatabaseSync, chatGuid: string, id: number, mode: NotifyMode): string {
  const pkg = getPackage(db, id);
  if (!isOwnedBy(pkg, "imessage", chatGuid)) return `No package #${id} found.`;
  setNotifyMode(db, id, mode);
  return `#${id} updates set to: ${mode}.`;
}

export function handleHelp(): string {
  return [
    "Commands:",
    "  add <trackingNumber> [carrier] [milestones|detailed] [label] — start tracking",
    "  list — show your tracked packages",
    "  status <id> — details + recent scans",
    "  notify <id> <milestones|detailed> — change update frequency",
    "  remove <id> — stop tracking",
  ].join("\n");
}
