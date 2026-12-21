import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "reply_dm_message",
    "Reply to a specific message in a chat",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      message_id: z.number().int().describe("The message id to reply to"),
      text: z.string().min(1).describe("Reply text"),
    },
    safe(async ({ chat, message_id, text }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      const sent = await client.sendMessage(entity, { message: text, replyTo: message_id });
      return { ok: true, sent: messageSummary(sent) };
    })
  );
}
