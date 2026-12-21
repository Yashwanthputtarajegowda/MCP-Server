import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "list_unread",
    "List chats that have unread messages",
    { limit: z.number().int().min(1).max(100).default(30).describe("How many chats to inspect") },
    safe(async ({ limit }) => {
      const client = await getClient();
      const dialogs = await client.getDialogs({ limit });
      const unread = dialogs.filter((d) => (d.unreadCount || 0) > 0);
      return { ok: true, count: unread.length, dialogs: unread.map(dialogSummary) };
    })
  );
}
