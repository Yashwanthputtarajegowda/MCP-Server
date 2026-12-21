import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "get_dm_history",
    "Read the message history of one personal DM or chat, newest first",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      limit: z.number().int().min(1).max(200).default(30).describe("How many messages"),
      before_id: z.number().int().optional().describe("Return messages older than this message id"),
    },
    safe(async ({ chat, limit, before_id }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      const messages = await client.getMessages(entity, {
        limit,
        ...(before_id ? { offsetId: before_id } : {}),
      });
      return { ok: true, count: messages.length, messages: messages.map(messageSummary) };
    })
  );
}
