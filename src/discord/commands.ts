import { SlashCommandBuilder } from "discord.js";

const NOTIFY_CHOICES = [
  { name: "Milestones only (status changes)", value: "milestones" },
  { name: "Detailed (every scan, incl. facility transit)", value: "detailed" },
] as const;

const trackCommand = new SlashCommandBuilder()
  .setName("track")
  .setDescription("Track a package")
  .addSubcommand((sub) =>
    sub
      .setName("add")
      .setDescription("Start tracking a package")
      .addStringOption((opt) => opt.setName("tracking_number").setDescription("Tracking number").setRequired(true))
      .addStringOption((opt) =>
        opt
          .setName("carrier")
          .setDescription("Carrier (omit to auto-detect via the free tier)")
          .addChoices({ name: "USPS", value: "usps" }, { name: "UPS", value: "ups" }, { name: "FedEx", value: "fedex" }),
      )
      .addStringOption((opt) =>
        opt.setName("updates").setDescription("Notification detail (default: milestones only)").addChoices(...NOTIFY_CHOICES),
      )
      .addStringOption((opt) => opt.setName("label").setDescription("Optional nickname for this package")),
  )
  .addSubcommand((sub) => sub.setName("list").setDescription("List your tracked packages"))
  .addSubcommand((sub) =>
    sub
      .setName("remove")
      .setDescription("Stop tracking a package")
      .addIntegerOption((opt) => opt.setName("id").setDescription("Package ID from /track list").setRequired(true)),
  )
  .addSubcommand((sub) =>
    sub
      .setName("status")
      .setDescription("Show detailed status and recent scan history")
      .addIntegerOption((opt) => opt.setName("id").setDescription("Package ID from /track list").setRequired(true)),
  )
  .addSubcommand((sub) =>
    sub
      .setName("notify")
      .setDescription("Change how chatty notifications are for a package")
      .addIntegerOption((opt) => opt.setName("id").setDescription("Package ID from /track list").setRequired(true))
      .addStringOption((opt) =>
        opt.setName("updates").setDescription("Notification detail").setRequired(true).addChoices(...NOTIFY_CHOICES),
      ),
  );

export const commands = [trackCommand];
