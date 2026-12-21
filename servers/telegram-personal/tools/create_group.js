import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "create_group",
    "Create a new group chat",
    {
      title: z.string().min(1).describe("Group name"),
      users: z.array(z.string()).default([]).describe("Usernames or ids to add right away"),
    },
    safe(async ({ title, users }) => {
      const client = await getClient();
      const created = await client.invoke(
        new Api.channels.CreateChannel({ title, about: "", megagroup: true })
      );
      let added = 0;
      if (users.length > 0) {
        const entities = [];
        for (const user of users) entities.push(await client.getInputEntity(user));
        await client.invoke(
          new Api.channels.InviteToChannel({ channel: created.chats[0], users: entities })
        );
        added = entities.length;
      }
      return { ok: true, group_id: String(created.chats[0].id), title, added };
    })
  );
}
