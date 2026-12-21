import { z } from "zod";
import { Api, safe, getClient } from "../lib.js";

export function register(server) {

  server.tool(
    "set_group_permissions",
    "Set what ordinary members may do in a group",
    {
      group: z.string().describe("Username (@name) or numeric id of the group"),
      allow_send_messages: z.boolean().default(true).describe("Members may send messages"),
      allow_send_media: z.boolean().default(true).describe("Members may send photos, files, links"),
      allow_add_users: z.boolean().default(true).describe("Members may invite others"),
      allow_pin: z.boolean().default(true).describe("Members may pin messages"),
      allow_change_info: z.boolean().default(true).describe("Members may change the group name and photo"),
    },
    safe(async (args) => {
      const client = await getClient();
      const entity = await client.getInputEntity(args.group);
      const rights = new Api.ChatBannedRights({
        untilDate: 0,
        sendMessages: !args.allow_send_messages,
        sendMedia: !args.allow_send_media,
        sendStickers: !args.allow_send_media,
        sendGifs: !args.allow_send_media,
        sendGames: !args.allow_send_media,
        sendInline: !args.allow_send_media,
        embedLinks: !args.allow_send_media,
        inviteUsers: !args.allow_add_users,
        pinMessages: !args.allow_pin,
        changeInfo: !args.allow_change_info,
      });
      await client.invoke(new Api.messages.EditChatDefaultBannedRights({ peer: entity, bannedRights: rights }));
      return { ok: true, group: args.group, permissions: {
        send_messages: args.allow_send_messages,
        send_media: args.allow_send_media,
        add_users: args.allow_add_users,
        pin: args.allow_pin,
        change_info: args.allow_change_info,
      } };
    })
  );
}
