import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "edit_dm_message",
    "Edit a message you sent",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      message_id: z.number().int().describe("The message id"),
      text: z.string().min(1).describe("New text"),
    },
    safe(async ({ chat, message_id, text }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      const edited = await client.editMessage(entity, { message: message_id, text });
      return { ok: true, edited: messageSummary(edited) };
    })
  );
}
