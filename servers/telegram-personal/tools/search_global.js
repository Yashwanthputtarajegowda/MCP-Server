import { z } from "zod";
import { Api, getClient, safe, toPlain } from "../lib.js";

export function register(server) {
  server.tool(
    "search_global",
    "Search Telegram by name: public channels, groups, bots and users, not only your own dialogs",
    {
      query: z.string().min(1).describe("Name or username to search for"),
      limit: z.number().int().min(1).max(50).default(20).describe("How many results"),
    },
    safe(async ({ query, limit }) => {
      const client = await getClient();
      const result = await client.invoke(
        new Api.contacts.Search({ q: query, limit })
      );

      const describe = (entity) => ({
        id: entity.id ? String(entity.id) : null,
        name: entity.title || [entity.firstName, entity.lastName].filter(Boolean).join(" ") || null,
        username: entity.username || null,
        kind: entity.bot
          ? "bot"
          : entity.megagroup
            ? "group"
            : entity.broadcast
              ? "channel"
              : entity.className === "User"
                ? "user"
                : entity.className || "unknown",
        members: entity.participantsCount ?? null,
        verified: Boolean(entity.verified),
      });

      return {
        ok: true,
        query,
        channels_and_groups: (result.chats || []).map(describe),
        users_and_bots: (result.users || []).map(describe),
        total: (result.chats || []).length + (result.users || []).length,
      };
    })
  );
}
