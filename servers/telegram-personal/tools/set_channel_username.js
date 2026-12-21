import { z } from "zod";
import { Api, ok, getClient, safe } from "../lib.js";

export function register(server) {

  server.tool(
    "set_channel_username",
    "Make a channel public by setting its username, or change the existing one",
    {
      channel: z.string().describe("Numeric id of the channel"),
      username: z.string().min(4).describe("New public username without @"),
    },
    safe(async ({ channel, username }) => {
      const client = await getClient();
      const entity = await client.getInputEntity(channel);
      await client.invoke(new Api.channels.UpdateUsername({ channel: entity, username }));
      return { ok: true, channel, username };
    })
  );
}
