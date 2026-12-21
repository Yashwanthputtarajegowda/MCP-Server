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
    "restrict_member",
    "Limit what one member may do, for a while or until lifted",
    {
      chat: z.string().describe("Username (@name) or numeric id of the chat"),
      user: z.string().describe("Username or id of the member"),
      allow_send_messages: z.boolean().default(true).describe("May send messages"),
      allow_send_media: z.boolean().default(true).describe("May send media"),
      seconds: z.number().int().min(0).default(0).describe("0 keeps the limit until lifted, otherwise seconds"),
    },
    safe(async (args) => {
      const client = await getClient();
      const channel = await client.getInputEntity(args.chat);
      const participant = await client.getInputEntity(args.user);
      const until = args.seconds > 0 ? Math.floor(Date.now() / 1000) + args.seconds : 0;
      await client.invoke(
        new Api.channels.EditBanned({
          channel,
          participant,
          banned_rights: new Api.ChatBannedRights({
            until_date: until,
            send_messages: !args.allow_send_messages,
            send_media: !args.allow_send_media,
          }),
        })
      );
      return { ok: true, chat: args.chat, user: args.user, restricted: true };
    })
  );
}
