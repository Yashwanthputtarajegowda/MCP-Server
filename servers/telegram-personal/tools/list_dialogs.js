import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "list_dialogs",
    "List your Telegram chats and personal DMs, newest first, with the last message in each",
    {
      limit: z.number().int().min(1).max(100).default(30).describe("How many chats to return"),
      archived: z.boolean().default(false).describe("Read the archived folder instead of the main list"),
    },
    safe(async ({ limit, archived }) => {
      const client = await getClient();
      const dialogs = await client.getDialogs({ limit, archived });
      return { ok: true, count: dialogs.length, dialogs: dialogs.map(dialogSummary) };
    })
  );
}
