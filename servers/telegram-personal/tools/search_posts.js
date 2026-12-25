import { z } from "zod";
import { Api, safe, getClient, messageSummary } from "../lib.js";

export function register(server) {
  server.tool(
    "search_posts",
    "Search posts across Telegram by keywords, including public channels you have not joined",
    {
      query: z.string().min(1).describe("Words to look for"),
      limit: z.number().int().min(1).max(50).default(20).describe("How many results"),
    },
    safe(async ({ query, limit }) => {
      const client = await getClient();
      const result = await client.invoke(
        new Api.messages.SearchGlobal({
          q: query,
          limit,
          folderId: 0,
          broadcastsOnly: false,
        })
      );

      const titles = new Map();
      for (const chat of result.chats || []) {
        titles.set(String(chat.id), chat.title || chat.username || null);
      }
      for (const user of result.users || []) {
        titles.set(String(user.id), user.username || user.firstName || null);
      }

      const posts = (result.messages || []).map((m) => ({
        ...messageSummary(m),
        chat_id: m.peerId?.channelId ? String(m.peerId.channelId) : null,
        chat_title: m.peerId?.channelId ? titles.get(String(m.peerId.channelId)) || null : null,
      }));

      return { ok: true, query, returned: posts.length, posts };
    })
  );
}
