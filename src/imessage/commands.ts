import type { Carrier, NotifyMode } from "../types.js";

export type Command =
  | { kind: "add"; trackingNumber: string; carrier?: Carrier; notifyMode?: NotifyMode; label?: string }
  | { kind: "list" }
  | { kind: "remove"; id: number }
  | { kind: "status"; id: number }
  | { kind: "notify"; id: number; mode: NotifyMode }
  | { kind: "help" };

export type AddCommand = Extract<Command, { kind: "add" }>;

const CARRIERS = new Set<string>(["usps", "ups", "fedex"]);
const NOTIFY_MODES = new Set<string>(["milestones", "detailed"]);

/**
 * iMessage has no slash-command UI, so this is a tiny free-text grammar:
 *   [track] add <trackingNumber> [carrier] [milestones|detailed] [label...]
 *   [track] list
 *   [track] remove <id>
 *   [track] status <id>
 *   [track] notify <id> <milestones|detailed>
 *   [track] help
 * The "track" prefix is optional (accepted so "track add ..." also works).
 * Anything that doesn't match is ignored (returns null) rather than replied
 * to, since this chat may carry other, unrelated messages.
 */
export function parseCommand(raw: string): Command | null {
  const text = raw.trim().replace(/^\/?track\s+/i, "");
  const [cmd, ...rest] = text.split(/\s+/).filter(Boolean);
  if (!cmd) return null;

  switch (cmd.toLowerCase()) {
    case "add": {
      const [trackingNumber, ...tokens] = rest;
      if (!trackingNumber) return null;
      let idx = 0;
      let carrier: Carrier | undefined;
      let notifyMode: NotifyMode | undefined;
      if (tokens[idx] && CARRIERS.has(tokens[idx].toLowerCase())) {
        carrier = tokens[idx].toLowerCase() as Carrier;
        idx++;
      }
      if (tokens[idx] && NOTIFY_MODES.has(tokens[idx].toLowerCase())) {
        notifyMode = tokens[idx].toLowerCase() as NotifyMode;
        idx++;
      }
      const label = tokens.slice(idx).join(" ") || undefined;
      return { kind: "add", trackingNumber, carrier, notifyMode, label };
    }
    case "list":
      return { kind: "list" };
    case "remove": {
      const id = Number(rest[0]);
      return Number.isFinite(id) ? { kind: "remove", id } : null;
    }
    case "status": {
      const id = Number(rest[0]);
      return Number.isFinite(id) ? { kind: "status", id } : null;
    }
    case "notify": {
      const id = Number(rest[0]);
      const mode = rest[1]?.toLowerCase();
      if (!Number.isFinite(id) || !mode || !NOTIFY_MODES.has(mode)) return null;
      return { kind: "notify", id, mode: mode as NotifyMode };
    }
    case "help":
      return { kind: "help" };
    default:
      return null;
  }
}
