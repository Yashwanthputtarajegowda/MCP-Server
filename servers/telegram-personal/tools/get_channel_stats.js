import { z } from "zod";
import { Api, safe, getClient, toPlain } from "../lib.js";

export function register(server) {
  server.tool(
    "get_channel_stats",
    "Subscribers, description and recent views for a channel. Works for public channels without admin rights; adds full statistics when you are an admin",
    {
      channel: z.string().describe("Username (@name) or numeric id of the channel"),
      posts: z.number().int().min(1).max(50).default(10).describe("How many recent posts to count views over"),
    },
    safe(async ({ channel, posts }) => {
      const client = await getClient();
      const entity = await client.getEntity(channel);
      const input = await client.getInputEntity(channel);

      const full = await client.invoke(new Api.channels.GetFullChannel({ channel: input }));
      const chat = full.chats?.[0] || {};

      const recent = await client.getMessages(entity, { limit: posts });
      const views = recent.map((m) => ({ id: m.id, views: m.views ?? null, date: m.date ? new Date(m.date * 1000).toISOString() : null }));
      const counted = views.filter((v) => typeof v.views === "number");
      const average = counted.length ? Math.round(counted.reduce((a, b) => a + b.views, 0) / counted.length) : null;

      const answer = {
        ok: true,
        channel,
        title: chat.title || null,
        username: chat.username || null,
        subscribers: chat.participantsCount ?? null,
        description: full.fullChat?.about || null,
        recent_posts: views,
        average_views: average,
        statistics: null,
      };

      try {
        answer.statistics = toPlain(
          await client.invoke(new Api.stats.GetBroadcastStats({ channel: input }))
        );
      } catch (error) {
        answer.statistics_error = "Full statistics need admin rights on this channel.";
      }

      return answer;
    })
  );
}
