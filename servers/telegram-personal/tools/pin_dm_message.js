import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "pin_dm_message",
    "Pin or unpin a message in a chat",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      message_id: z.number().int().describe("The message id"),
      unpin: z.boolean().default(false).describe("Set true to unpin instead of pin"),
    },
    safe(async ({ chat, message_id, unpin }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      if (unpin) await client.unpinMessage(entity, message_id);
      else await client.pinMessage(entity, message_id);
      return { ok: true, chat, message_id, pinned: !unpin };
    })
  );
}
