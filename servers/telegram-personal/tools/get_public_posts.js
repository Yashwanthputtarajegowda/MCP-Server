import { z } from "zod";
import { Api, getClient, safe, messageSummary } from "../lib.js";

export function register(server) {
  server.tool(
    "get_public_posts",
    "Read the recent posts of a public channel or group by its username, without joining it",
    {
      chat: z.string().describe("Username (@name) or numeric id of the channel or group"),
      limit: z.number().int().min(1).max(100).default(20).describe("How many posts"),
      query: z.string().optional().describe("Only return posts whose text contains this"),
    },
    safe(async ({ chat, limit, query }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);

      const messages = await client.getMessages(entity, { limit });
      let list = messages.map(messageSummary);
      if (query) {
        const needle = query.toLowerCase();
        list = list.filter((m) => (m.text || "").toLowerCase().includes(needle));
      }

      return {
        ok: true,
        chat,
        title: entity.title || null,
        username: entity.username || null,
        returned: list.length,
        posts: list,
      };
    })
  );
}
