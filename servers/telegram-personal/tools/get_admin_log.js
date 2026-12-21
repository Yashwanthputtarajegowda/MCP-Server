import { z } from "zod";
import { Api, ok, getClient, safe } from "../lib.js";

export function register(server) {

  server.tool(
    "get_admin_log",
    "Read the recent admin log of a channel or group: who changed what",
    {
      chat: z.string().describe("Username (@name) or numeric id of the channel or group"),
      limit: z.number().int().min(1).max(100).default(20).describe("How many events"),
    },
    safe(async ({ chat, limit }) => {
      const client = await getClient();
      const entity = await client.getInputEntity(chat);
      const log = await client.invoke(
        new Api.channels.GetAdminLog({ channel: entity, q: "", max_id: 0, min_id: 0, limit })
      );
      return {
        ok: true,
        count: (log.events || []).length,
        events: (log.events || []).map((e) => ({
          id: String(e.id),
          type: e.className,
          date: e.date ? new Date(e.date * 1000).toISOString() : null,
          user_id: e.userId ? String(e.userId) : null,
          action: e.action ? e.action.className : null,
        })),
      };
    })
  );
}
