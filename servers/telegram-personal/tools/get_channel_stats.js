import { z } from "zod";
import { Api, ok, getClient, safe } from "../lib.js";

export function register(server) {

  server.tool(
    "get_channel_stats",
    "Read a channel's statistics: follower count, views and growth. Requires admin rights and a channel with enough history",
    { channel: z.string().describe("Username (@name) or numeric id of the channel") },
    safe(async ({ channel }) => {
      const client = await getClient();
      const entity = await client.getInputEntity(channel);
      const stats = await client.invoke(new Api.stats.GetBroadcastStats({ channel: entity }));
      return { ok: true, channel, stats: JSON.parse(JSON.stringify(stats)) };
    })
  );
}
