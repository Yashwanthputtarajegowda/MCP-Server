import { z } from "zod";
import { Api, ok, getClient, safe } from "../lib.js";

export function register(server) {

  server.tool(
    "remove_channel_username",
    "Make a channel private by removing its username",
    { channel: z.string().describe("Username (@name) or numeric id of the channel") },
    safe(async ({ channel }) => {
      const client = await getClient();
      const entity = await client.getInputEntity(channel);
      await client.invoke(new Api.channels.UpdateUsername({ channel: entity, username: "" }));
      return { ok: true, channel, username: null };
    })
  );
}
