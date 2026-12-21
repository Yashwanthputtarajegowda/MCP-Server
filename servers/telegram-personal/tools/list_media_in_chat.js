import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "list_media_in_chat",
    "List photos and videos in a chat",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      limit: z.number().int().min(1).max(100).default(20).describe("How many media messages"),
    },
    safe(async ({ chat, limit }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      const messages = await client.getMessages(entity, {
        limit,
        filter: new Api.InputMessagesFilterPhotoVideo(),
      });
      return { ok: true, count: messages.length, messages: messages.map(messageSummary) };
    })
  );
}
