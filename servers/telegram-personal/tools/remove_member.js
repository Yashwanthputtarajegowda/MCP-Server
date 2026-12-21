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
    "remove_member",
    "Remove someone from a group or channel without banning them",
    {
      chat: z.string().describe("Username (@name) or numeric id of the chat"),
      user: z.string().describe("Username or id of the member"),
    },
    safe(async ({ chat, user }) => {
      const client = await getClient();
      const channel = await client.getInputEntity(chat);
      const participant = await client.getInputEntity(user);
      const kick = new Api.ChatBannedRights({ untilDate: 0, viewMessages: true });
      const free = new Api.ChatBannedRights({ untilDate: 0 });
      await client.invoke(new Api.channels.EditBanned({ channel, participant, bannedRights: kick }));
      await client.invoke(new Api.channels.EditBanned({ channel, participant, bannedRights: free }));
      return { ok: true, chat, user, removed: true };
    })
  );
}
