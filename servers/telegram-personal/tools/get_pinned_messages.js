import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "get_pinned_messages",
    "List the pinned messages of a chat",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      limit: z.number().int().min(1).max(200).default(100).describe("How many recent messages to inspect"),
    },
    safe(async ({ chat, limit }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      const messages = await client.getMessages(entity, { limit });
      const pinned = messages.filter((m) => m.pinned);
      return { ok: true, count: pinned.length, messages: pinned.map(messageSummary) };
    })
  );
}
