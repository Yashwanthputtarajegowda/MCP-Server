import { z } from "zod";
import { Api, ok, getClient, safe } from "../lib.js";

export function register(server) {

  server.tool(
    "delete_channel",
    "Delete a channel you own. This cannot be undone",
    { channel: z.string().describe("Username (@name) or numeric id of the channel") },
    safe(async ({ channel }) => {
      const client = await getClient();
      const entity = await client.getInputEntity(channel);
      await client.invoke(new Api.channels.DeleteChannel({ channel: entity }));
      return { ok: true, deleted: channel };
    })
  );
}
