import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "add_group_member",
    "Add users to a group you own or administer",
    {
      group: z.string().describe("Username (@name) or numeric id of the group"),
      users: z.array(z.string()).min(1).describe("Usernames or ids to add"),
    },
    safe(async ({ group, users }) => {
      const client = await getClient();
      const channel = await client.getInputEntity(group);
      const entities = [];
      for (const user of users) entities.push(await client.getInputEntity(user));
      await client.invoke(new Api.channels.InviteToChannel({ channel, users: entities }));
      return { ok: true, group, added: entities.length };
    })
  );
}
