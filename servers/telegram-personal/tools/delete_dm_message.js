import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "delete_dm_message",
    "Delete messages from a chat, for both sides",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      message_ids: z.array(z.number().int()).min(1).describe("Message ids to delete"),
    },
    safe(async ({ chat, message_ids }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      await client.deleteMessages(entity, message_ids, { revoke: true });
      return { ok: true, deleted: message_ids.length };
    })
  );
}
