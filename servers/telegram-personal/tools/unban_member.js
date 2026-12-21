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
    "unban_member",
    "Lift a ban so the person can join again",
    {
      chat: z.string().describe("Username (@name) or numeric id of the chat"),
      user: z.string().describe("Username or id of the banned user"),
    },
    safe(async ({ chat, user }) => {
      const client = await getClient();
      const channel = await client.getInputEntity(chat);
      const participant = await client.getInputEntity(user);
      await client.invoke(
        new Api.channels.EditBanned({
          channel,
          participant,
          banned_rights: new Api.ChatBannedRights({ until_date: 0 }),
        })
      );
      return { ok: true, chat, user, banned: false };
    })
  );
}
