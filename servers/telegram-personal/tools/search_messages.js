import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "search_messages",
    "Search your personal DMs for a word or phrase. Scans your recent chats, not the whole account",
    {
      query: z.string().min(1).describe("Text to search for"),
      limit: z.number().int().min(1).max(50).default(20).describe("Maximum results"),
      chats_to_scan: z.number().int().min(1).max(100).default(30).describe("How many recent chats to scan"),
    },
    safe(async ({ query, limit, chats_to_scan }) => {
      const client = await getClient();
      const dialogs = await client.getDialogs({ limit: chats_to_scan });
      const hits = [];
      for (const dialog of dialogs) {
        if (hits.length >= limit) break;
        try {
          const messages = await client.getMessages(dialog.entity, { search: query, limit: 5 });
          for (const message of messages) {
            hits.push({ chat: dialog.name, chat_id: String(dialog.id), ...messageSummary(message) });
            if (hits.length >= limit) break;
          }
        } catch {
          // A chat we cannot read (left group, blocked) must not stop the search.
        }
      }
      return { ok: true, count: hits.length, scanned: dialogs.length, messages: hits };
    })
  );
}
