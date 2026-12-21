import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "mark_dm_read",
    "Mark a chat as read",
    { chat: z.string().describe("Username (@name), phone, or numeric id of the chat") },
    safe(async ({ chat }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      await client.markAsRead(entity);
      return { ok: true, chat };
    })
  );
}
