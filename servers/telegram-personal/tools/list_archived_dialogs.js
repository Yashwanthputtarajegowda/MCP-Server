import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "list_archived_dialogs",
    "List chats in your archived folder",
    { limit: z.number().int().min(1).max(100).default(30).describe("How many chats") },
    safe(async ({ limit }) => {
      const client = await getClient();
      const dialogs = await client.getDialogs({ limit, archived: true });
      return { ok: true, count: dialogs.length, dialogs: dialogs.map(dialogSummary) };
    })
  );
}
