import { z } from "zod";
import { Api, safe, getClient } from "../lib.js";

function person(u) {
  return {
    id: String(u.id),
    name: [u.firstName, u.lastName].filter(Boolean).join(" "),
    username: u.username || null,
  };
}

export function register(server) {

  server.tool(
    "demote_admin",
    "Remove all admin rights from someone",
    {
      chat: z.string().describe("Username (@name) or numeric id of the chat"),
      user: z.string().describe("Username or id of the admin"),
    },
    safe(async ({ chat, user }) => {
      const client = await getClient();
      const channel = await client.getInputEntity(chat);
      const member = await client.getEntity(user);
      const target = new Api.InputUser({ userId: member.id, accessHash: member.accessHash });
      await client.invoke(
        new Api.channels.EditAdmin({
          channel,
          userId: target,
          adminRights: new Api.ChatAdminRights({}),
          rank: "",
        })
      );
      return { ok: true, chat, user, admin: false };
    })
  );
}
