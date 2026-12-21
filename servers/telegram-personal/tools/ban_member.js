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
    "ban_member",
    "Ban someone from a group or channel, permanently or for a number of seconds",
    {
      chat: z.string().describe("Username (@name) or numeric id of the chat"),
      user: z.string().describe("Username or id of the member"),
      seconds: z.number().int().min(0).default(0).describe("0 bans permanently, otherwise seconds from now"),
    },
    safe(async ({ chat, user, seconds }) => {
      const client = await getClient();
      const channel = await client.getInputEntity(chat);
      const participant = await client.getInputEntity(user);
      const until = seconds > 0 ? Math.floor(Date.now() / 1000) + seconds : 0;
      await client.invoke(
        new Api.channels.EditBanned({
          channel,
          participant,
          banned_rights: new Api.ChatBannedRights({ until_date: until, view_messages: true }),
        })
      );
      return { ok: true, chat, user, banned_until: until || "forever" };
    })
  );
}
