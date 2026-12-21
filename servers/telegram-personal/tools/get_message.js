import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "get_message",
    "Get one message by its id from a chat",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      message_id: z.number().int().describe("The message id"),
    },
    safe(async ({ chat, message_id }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      const message = await client.getMessages(entity, { ids: [message_id] });
      const found = message?.[0];
      if (!found) return { ok: false, error: "Message not found." };
      return { ok: true, message: messageSummary(found) };
    })
  );
}
