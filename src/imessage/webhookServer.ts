import http from "node:http";
import type { DatabaseSync } from "node:sqlite";
import { config } from "../config.js";
import type { Scheduler } from "../scheduler/scheduler.js";
import { sendText } from "./client.js";
import { parseCommand } from "./commands.js";
import { handleAdd, handleHelp, handleList, handleNotify, handleRemove, handleStatus } from "./handlers.js";

interface BlueBubblesNewMessagePayload {
  type?: string;
  data?: {
    text?: string;
    isFromMe?: boolean;
    chats?: { guid?: string }[];
  };
}

async function handleIncoming(db: DatabaseSync, chatGuid: string, text: string, scheduler: Scheduler): Promise<void> {
  const cmd = parseCommand(text);
  if (!cmd) return; // not addressed to us — this chat may carry other traffic

  let reply: string;
  try {
    switch (cmd.kind) {
      case "add":
        reply = await handleAdd(db, chatGuid, cmd, scheduler);
        break;
      case "list":
        reply = handleList(db, chatGuid);
        break;
      case "remove":
        reply = handleRemove(db, chatGuid, cmd.id);
        break;
      case "status":
        reply = handleStatus(db, chatGuid, cmd.id);
        break;
      case "notify":
        reply = handleNotify(db, chatGuid, cmd.id, cmd.mode);
        break;
      case "help":
        reply = handleHelp();
        break;
    }
  } catch (err) {
    reply = `Something went wrong: ${(err as Error).message}`;
  }

  try {
    await sendText(chatGuid, reply);
  } catch (err) {
    console.error("[imessage] failed to send reply:", err);
  }
}

export function startWebhookServer(db: DatabaseSync, scheduler: Scheduler): http.Server {
  const { webhookPort, webhookPath } = config.bluebubbles;

  const server = http.createServer((req, res) => {
    if (req.method !== "POST" || req.url !== webhookPath) {
      res.writeHead(404).end();
      return;
    }

    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      res.writeHead(200).end(); // ack immediately; BlueBubbles doesn't wait on us

      let payload: BlueBubblesNewMessagePayload;
      try {
        payload = JSON.parse(body);
      } catch {
        console.error("[imessage] received non-JSON webhook body");
        return;
      }

      if (payload.type !== "new-message" || payload.data?.isFromMe) return;

      const chatGuid = payload.data?.chats?.[0]?.guid;
      const text = payload.data?.text;
      if (!chatGuid || !text) return;

      void handleIncoming(db, chatGuid, text, scheduler);
    });
  });

  server.listen(webhookPort, () => {
    console.log(`[imessage] webhook server listening on :${webhookPort}${webhookPath}`);
  });

  return server;
}
