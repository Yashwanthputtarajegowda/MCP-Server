import { z } from "zod";
import { Api, ok, getClient, safe } from "../lib.js";

export function register(server) {

  server.tool(
    "set_discussion_group",
    "Link or unlink a discussion group to a channel",
    {
      channel: z.string().describe("Username (@name) or numeric id of the channel"),
      group: z.string().default("").describe("Group to link; leave empty to unlink"),
    },
    safe(async ({ channel, group }) => {
      const client = await getClient();
      const broadcast = await client.getInputEntity(channel);
      const linked = group ? await client.getInputEntity(group) : new Api.InputChannelEmpty();
      await client.invoke(new Api.channels.SetDiscussionGroup({ broadcast, group: linked }));
      return { ok: true, channel, discussion_group: group || null };
    })
  );
}
