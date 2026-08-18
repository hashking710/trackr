import { Client, Events, GatewayIntentBits, MessageFlags } from "discord.js";
import type { DatabaseSync } from "node:sqlite";
import { config } from "../config.js";
import type { Scheduler } from "../scheduler/scheduler.js";
import { handleAdd, handleList, handleNotify, handleNotifySelect, handleRefreshButton, handleRemove, handleStatus } from "./handlers.js";
import { NOTIFY_SELECT_PREFIX, REFRESH_BUTTON_PREFIX } from "./format.js";

export function createDiscordBot(db: DatabaseSync, scheduler: Scheduler): Client {
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });

  client.on(Events.InteractionCreate, async (interaction) => {
    try {
      if (interaction.isStringSelectMenu() && interaction.customId.startsWith(NOTIFY_SELECT_PREFIX)) {
        await handleNotifySelect(db, interaction);
        return;
      }

      if (interaction.isButton() && interaction.customId.startsWith(REFRESH_BUTTON_PREFIX)) {
        await handleRefreshButton(db, interaction, scheduler);
        return;
      }

      if (!interaction.isChatInputCommand() || interaction.commandName !== "track") return;

      switch (interaction.options.getSubcommand()) {
        case "add":
          await handleAdd(db, interaction, scheduler);
          break;
        case "list":
          await handleList(db, interaction);
          break;
        case "remove":
          await handleRemove(db, interaction);
          break;
        case "status":
          await handleStatus(db, interaction);
          break;
        case "notify":
          await handleNotify(db, interaction);
          break;
      }
    } catch (err) {
      console.error("[discord] interaction failed:", err);
      const content = `Something went wrong: ${(err as Error).message}`;
      if (interaction.isRepliable() && (interaction.replied || interaction.deferred)) {
        await interaction.followUp({ content, flags: MessageFlags.Ephemeral });
      } else if (interaction.isRepliable()) {
        await interaction.reply({ content, flags: MessageFlags.Ephemeral });
      }
    }
  });

  client.once(Events.ClientReady, (c) => {
    console.log(`[discord] logged in as ${c.user.tag}`);
  });

  return client;
}

export async function startDiscordBot(db: DatabaseSync, scheduler: Scheduler): Promise<Client> {
  const token = config.discord.token;
  if (!token) throw new Error("DISCORD_TOKEN not set");
  const client = createDiscordBot(db, scheduler);
  await client.login(token);
  return client;
}
