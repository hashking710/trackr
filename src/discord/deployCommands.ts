/** Registers slash commands with Discord. Run once at startup / whenever commands.ts changes. */
import { REST, Routes } from "discord.js";
import { config } from "../config.js";
import { commands } from "./commands.js";

async function main(): Promise<number> {
  const token = config.discord.token;
  const clientId = config.discord.clientId;
  if (!token || !clientId) {
    console.error("DISCORD_TOKEN / DISCORD_CLIENT_ID not set");
    return 1;
  }

  const rest = new REST().setToken(token);
  const body = commands.map((c) => c.toJSON());

  const route = config.discord.guildId
    ? Routes.applicationGuildCommands(clientId, config.discord.guildId)
    : Routes.applicationCommands(clientId);

  try {
    await rest.put(route, { body });
  } catch (err) {
    console.error(`Command registration failed: ${(err as Error).message}`);
    if ((err as { code?: number }).code === 50001) {
      console.error(
        `The bot isn't in guild ${config.discord.guildId} yet (or lacks the applications.commands scope there). Invite it first:\n` +
          `https://discord.com/oauth2/authorize?client_id=${clientId}&scope=bot%20applications.commands&permissions=2048`,
      );
    }
    return 1;
  }

  console.log(
    `Registered ${body.length} command(s) ${config.discord.guildId ? `to guild ${config.discord.guildId} (instant)` : "globally (can take up to ~1h to propagate)"}`,
  );
  return 0;
}

process.exitCode = await main();
