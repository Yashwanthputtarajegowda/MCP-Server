import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "search_in_chat",
    "Search inside one chat for a word or phrase",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      query: z.string().min(1).describe("Text to search for"),
      limit: z.number().int().min(1).max(100).default(20).describe("Maximum results"),
    },
    safe(async ({ chat, query, limit }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      const messages = await client.getMessages(entity, { search: query, limit });
      return { ok: true, count: messages.length, messages: messages.map(messageSummary) };
    })
  );
}
