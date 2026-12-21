import { z } from "zod";
import { Api, ok, getClient, safe } from "../lib.js";

export function register(server) {

  server.tool(
    "create_channel",
    "Create a broadcast channel, public or private",
    {
      title: z.string().min(1).describe("Channel name"),
      about: z.string().default("").describe("Channel description"),
      username: z.string().optional().describe("Public username without @; omit for a private channel"),
    },
    safe(async ({ title, about, username }) => {
      const client = await getClient();
      const created = await client.invoke(
        new Api.channels.CreateChannel({ title, about, broadcast: true, megagroup: false })
      );
      const channel = created.chats[0];
      if (username) {
        const input = await client.getInputEntity(channel);
        await client.invoke(new Api.channels.UpdateUsername({ channel: input, username }));
      }
      return { ok: true, channel_id: String(channel.id), title, username: username || null };
    })
  );
}
