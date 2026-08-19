import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, StringSelectMenuBuilder } from "discord.js";
import type { PackageRow, ScanEvent } from "../types.js";
import { carrierLabel, isDelivered, JOURNEY_STAGES, tierEmoji, tierLabel } from "../formatting.js";

export const NOTIFY_SELECT_PREFIX = "notify:";
export const REFRESH_BUTTON_PREFIX = "refresh:";

export function buildNotifyModeRow(pkg: PackageRow): ActionRowBuilder<StringSelectMenuBuilder> {
  const select = new StringSelectMenuBuilder()
    .setCustomId(`${NOTIFY_SELECT_PREFIX}${pkg.id}`)
    .setPlaceholder(`Updates: ${pkg.notify_mode}`)
    .addOptions(
      {
        label: "Milestones only",
        description: "Notify only when status changes (recommended)",
        value: "milestones",
        default: pkg.notify_mode === "milestones",
        emoji: "🔔",
      },
      {
        label: "Detailed",
        description: "Notify on every scan, including facility-to-facility transit",
        value: "detailed",
        default: pkg.notify_mode === "detailed",
        emoji: "📋",
      },
    );
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select);
}

export function buildActionRow(pkg: PackageRow): ActionRowBuilder<ButtonBuilder> {
  const refresh = new ButtonBuilder()
    .setCustomId(`${REFRESH_BUTTON_PREFIX}${pkg.id}`)
    .setLabel("Check now")
    .setEmoji("🔄")
    .setStyle(ButtonStyle.Secondary);
  return new ActionRowBuilder<ButtonBuilder>().addComponents(refresh);
}

function unixSec(ms: number): number {
  return Math.floor(ms / 1000);
}

export function tierColor(pkg: PackageRow): number {
  switch (pkg.tier) {
    case "IN_TRANSIT":
      return 0x3498db; // blue
    case "ETA_TODAY":
      return 0xf39c12; // amber
    case "SETTLED":
      return isDelivered(pkg) ? 0x2ecc71 : 0xe74c3c; // green / red
    case "STALE":
      return 0x95a5a6; // grey
  }
}

function packageTitle(pkg: PackageRow): string {
  const who = pkg.label ? pkg.label : `${carrierLabel(pkg)} ${pkg.tracking_number}`;
  return `${tierEmoji(pkg)} #${pkg.id} · ${who}`;
}

/** Markdown "journey" bar: completed steps struck through, current step bold. */
function progressBarMarkdown(pkg: PackageRow): string {
  if (pkg.tier === "STALE") return "⏳ **No recent updates**";
  if (pkg.tier === "SETTLED" && !isDelivered(pkg)) return "⚠️ **Exception**";

  const currentIndex = JOURNEY_STAGES.findIndex((s) => s.tier === pkg.tier);
  return JOURNEY_STAGES.map((s, i) => {
    const text = `${s.emoji} ${s.label}`;
    if (i < currentIndex) return `~~${text}~~`;
    if (i === currentIndex) return `**${text}**`;
    return text;
  }).join("  ▸  ");
}

function applyCommonFooter(embed: EmbedBuilder, pkg: PackageRow, extra?: string): EmbedBuilder {
  const text = ["Trackr", `#${pkg.id}`, extra].filter(Boolean).join(" · ");
  return embed.setFooter({ text }).setTimestamp();
}

/** Discord native date timestamp for the package's expected delivery date
 * (renders localized per viewer), or null if the carrier hasn't given one yet. */
function deliveryTimestamp(pkg: PackageRow): string | null {
  if (!pkg.expected_delivery_date) return null;
  return `<t:${unixSec(Date.parse(`${pkg.expected_delivery_date}T00:00:00Z`))}:D>`;
}

/** Adds the "Expected delivery" field if the package has a known date — shared
 * by buildStatusEmbed, buildNotificationEmbed, and buildAddedEmbed. */
function addExpectedDeliveryField(embed: EmbedBuilder, pkg: PackageRow): void {
  const ts = deliveryTimestamp(pkg);
  if (ts) embed.addFields({ name: "Expected delivery", value: ts, inline: true });
}

export function buildAddedEmbed(
  pkg: PackageRow,
  extra: { credits?: { used: number; limit: number }; hint?: string },
): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(tierColor(pkg))
    .setTitle(`Now tracking #${pkg.id}`)
    .setDescription(
      [
        pkg.label ? `**${pkg.label}**` : undefined,
        `${carrierLabel(pkg)} \`${pkg.tracking_number}\``,
        "",
        progressBarMarkdown(pkg),
      ]
        .filter((l) => l !== undefined)
        .join("\n"),
    )
    .addFields(
      { name: "Status", value: pkg.last_status ?? "Checking…", inline: true },
      { name: "Updates", value: pkg.notify_mode, inline: true },
    );

  addExpectedDeliveryField(embed, pkg);

  if (extra.credits) {
    embed.addFields({
      name: "TrackingMore credits",
      value: `${extra.credits.used}/${extra.credits.limit} used this month`,
    });
  }

  return applyCommonFooter(embed, pkg, extra.hint);
}

export function buildStatusEmbed(pkg: PackageRow, events: ScanEvent[]): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(tierColor(pkg))
    .setTitle(packageTitle(pkg))
    .setDescription(`${carrierLabel(pkg)} \`${pkg.tracking_number}\`\n\n${progressBarMarkdown(pkg)}`)
    .addFields(
      { name: "Status", value: pkg.last_status ?? "No status yet", inline: true },
      { name: "Updates", value: pkg.notify_mode, inline: true },
    );

  addExpectedDeliveryField(embed, pkg);

  const scans = events.length
    ? events
        .slice()
        .sort((a, b) => b.occurredAt - a.occurredAt)
        .map((e) => `<t:${unixSec(e.occurredAt)}:R> — ${e.description}${e.location ? ` (${e.location})` : ""}`)
        .join("\n")
    : "No scans yet";
  embed.addFields({ name: "Recent scans", value: scans });

  return applyCommonFooter(embed, pkg);
}

export function buildNotificationEmbed(pkg: PackageRow, events: ScanEvent[]): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(tierColor(pkg))
    .setAuthor({ name: "Package update" })
    .setTitle(packageTitle(pkg))
    .setDescription(`${carrierLabel(pkg)} \`${pkg.tracking_number}\`\n\n${progressBarMarkdown(pkg)}`);

  if (pkg.notify_mode === "detailed") {
    const scans = events
      .slice()
      .sort((a, b) => a.occurredAt - b.occurredAt)
      .map((e) => `<t:${unixSec(e.occurredAt)}:t> — ${e.description}${e.location ? ` (${e.location})` : ""}`)
      .join("\n");
    embed.addFields({ name: events.length > 1 ? "New scans" : "New scan", value: scans });
  } else {
    embed.addFields({ name: "Status", value: pkg.last_status ?? "Updated", inline: true });
  }

  addExpectedDeliveryField(embed, pkg);

  return applyCommonFooter(embed, pkg, `Updates: ${pkg.notify_mode}`);
}

export function buildListEmbed(packages: PackageRow[]): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle("📬 Your tracked packages")
    .setTimestamp()
    .setFooter({ text: "Trackr" });

  for (const pkg of packages) {
    const ts = deliveryTimestamp(pkg);
    const eta = ts ? `\nExpected: ${ts}` : "";
    embed.addFields({
      name: packageTitle(pkg),
      value: `${carrierLabel(pkg)} \`${pkg.tracking_number}\`\n${tierLabel(pkg)} · ${pkg.last_status ?? "No status yet"}${eta}\n_updates: ${pkg.notify_mode}_`,
    });
  }
  return embed;
}

export function buildSimpleEmbed(title: string, description: string, color: number): EmbedBuilder {
  return new EmbedBuilder().setColor(color).setTitle(title).setDescription(description).setTimestamp();
}

export const COLOR_SUCCESS = 0x2ecc71;
export const COLOR_ERROR = 0xe74c3c;
