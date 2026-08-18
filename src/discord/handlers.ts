import { MessageFlags, type ButtonInteraction, type ChatInputCommandInteraction, type StringSelectMenuInteraction } from "discord.js";
import type { DatabaseSync } from "node:sqlite";
import { getPackage, listPackages, removePackage, setNotifyMode } from "../db/packages.js";
import { getRecentScanEvents } from "../db/scanEvents.js";
import { addAndCheckPackage, isOwnedBy } from "../packageActions.js";
import type { Scheduler } from "../scheduler/scheduler.js";
import type { Carrier, NotifyMode } from "../types.js";
import {
  buildActionRow,
  buildAddedEmbed,
  buildListEmbed,
  buildNotifyModeRow,
  buildSimpleEmbed,
  buildStatusEmbed,
  COLOR_ERROR,
  COLOR_SUCCESS,
  NOTIFY_SELECT_PREFIX,
  REFRESH_BUTTON_PREFIX,
} from "./format.js";

const EPHEMERAL = { flags: MessageFlags.Ephemeral } as const;

function statusComponents(pkg: NonNullable<ReturnType<typeof getPackage>>) {
  return [buildNotifyModeRow(pkg), buildActionRow(pkg)];
}

function notFoundReply(id: number) {
  return { embeds: [buildSimpleEmbed("Not found", `No package #${id} found for you.`, COLOR_ERROR)], ...EPHEMERAL };
}

function idFromCustomId(customId: string, prefix: string): number {
  return Number(customId.slice(prefix.length));
}

export async function handleAdd(db: DatabaseSync, interaction: ChatInputCommandInteraction, scheduler: Scheduler): Promise<void> {
  const trackingNumber = interaction.options.getString("tracking_number", true).trim();
  const carrierOpt = (interaction.options.getString("carrier") as Carrier | null) ?? undefined;
  const notifyMode = (interaction.options.getString("updates") as NotifyMode | null) ?? undefined;
  const label = interaction.options.getString("label") ?? undefined;

  // Registering with TrackingMore (or hitting a slow carrier API) can take
  // longer than Discord's 3s initial-response window, so defer immediately.
  await interaction.deferReply(EPHEMERAL);

  const outcome = await addAndCheckPackage(db, scheduler, {
    trackingNumber,
    ownerChannel: "discord",
    ownerRef: interaction.user.id,
    label,
    notifyMode,
    carrier: carrierOpt,
  });

  if ("error" in outcome) {
    await interaction.editReply({
      embeds: [buildSimpleEmbed("Couldn't add that package", outcome.error, COLOR_ERROR)],
    });
    return;
  }

  await interaction.editReply({
    embeds: [buildAddedEmbed(outcome.pkg, { credits: outcome.credits, hint: outcome.hint })],
    components: statusComponents(outcome.pkg),
  });
}

export async function handleList(db: DatabaseSync, interaction: ChatInputCommandInteraction): Promise<void> {
  const packages = listPackages(db, "discord", interaction.user.id);
  if (packages.length === 0) {
    await interaction.reply({
      embeds: [buildSimpleEmbed("No packages yet", "Use /track add to start tracking one.", COLOR_ERROR)],
      ...EPHEMERAL,
    });
    return;
  }

  await interaction.reply({ embeds: [buildListEmbed(packages)], ...EPHEMERAL });
}

export async function handleRemove(db: DatabaseSync, interaction: ChatInputCommandInteraction): Promise<void> {
  const id = interaction.options.getInteger("id", true);
  const pkg = getPackage(db, id);

  if (!isOwnedBy(pkg, "discord", interaction.user.id)) {
    await interaction.reply(notFoundReply(id));
    return;
  }

  removePackage(db, id);
  await interaction.reply({ embeds: [buildSimpleEmbed("Stopped tracking", `#${id} removed.`, COLOR_SUCCESS)], ...EPHEMERAL });
}

export async function handleStatus(db: DatabaseSync, interaction: ChatInputCommandInteraction): Promise<void> {
  const id = interaction.options.getInteger("id", true);
  const pkg = getPackage(db, id);

  if (!isOwnedBy(pkg, "discord", interaction.user.id)) {
    await interaction.reply(notFoundReply(id));
    return;
  }

  const events = getRecentScanEvents(db, id, 5);
  await interaction.reply({ embeds: [buildStatusEmbed(pkg!, events)], components: statusComponents(pkg!), ...EPHEMERAL });
}

export async function handleNotify(db: DatabaseSync, interaction: ChatInputCommandInteraction): Promise<void> {
  const id = interaction.options.getInteger("id", true);
  const mode = interaction.options.getString("updates", true) as NotifyMode;
  const pkg = getPackage(db, id);

  if (!isOwnedBy(pkg, "discord", interaction.user.id)) {
    await interaction.reply(notFoundReply(id));
    return;
  }

  setNotifyMode(db, id, mode);
  await interaction.reply({
    embeds: [buildSimpleEmbed("Updates changed", `#${id} updates set to: **${mode}**.`, COLOR_SUCCESS)],
    ...EPHEMERAL,
  });
}

/** Handles the "Updates: milestones/detailed" select menu attached to /track add and /track status replies. */
export async function handleNotifySelect(db: DatabaseSync, interaction: StringSelectMenuInteraction): Promise<void> {
  const id = idFromCustomId(interaction.customId, NOTIFY_SELECT_PREFIX);
  const mode = interaction.values[0] as NotifyMode;
  const pkg = getPackage(db, id);

  if (!isOwnedBy(pkg, "discord", interaction.user.id)) {
    await interaction.reply(notFoundReply(id));
    return;
  }

  setNotifyMode(db, id, mode);
  const updated = getPackage(db, id)!;
  const events = getRecentScanEvents(db, id, 5);

  // Refresh the message in place (no new reply) so the dropdown's default
  // selection and the "Updates" field both reflect the change immediately.
  await interaction.update({ embeds: [buildStatusEmbed(updated, events)], components: statusComponents(updated) });
}

/** Handles the "Check now" button attached to /track add and /track status replies. */
export async function handleRefreshButton(db: DatabaseSync, interaction: ButtonInteraction, scheduler: Scheduler): Promise<void> {
  const id = idFromCustomId(interaction.customId, REFRESH_BUTTON_PREFIX);
  const pkg = getPackage(db, id);

  if (!isOwnedBy(pkg, "discord", interaction.user.id)) {
    await interaction.reply(notFoundReply(id));
    return;
  }

  // Polling (registering with TrackingMore, or a slow carrier API) can take
  // longer than Discord's 3s window, so acknowledge immediately.
  await interaction.deferUpdate();
  await scheduler.pollNow(id);

  const updated = getPackage(db, id)!;
  const events = getRecentScanEvents(db, id, 5);
  await interaction.editReply({ embeds: [buildStatusEmbed(updated, events)], components: statusComponents(updated) });
}
