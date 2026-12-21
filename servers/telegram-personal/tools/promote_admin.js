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
    "promote_admin",
    "Give someone admin rights in a group or channel",
    {
      chat: z.string().describe("Username (@name) or numeric id of the chat"),
      user: z.string().describe("Username or id of the member"),
      can_delete_messages: z.boolean().default(true).describe("May delete others' messages"),
      can_ban_users: z.boolean().default(true).describe("May ban members"),
      can_invite_users: z.boolean().default(true).describe("May add members"),
      can_pin_messages: z.boolean().default(true).describe("May pin messages"),
      can_change_info: z.boolean().default(false).describe("May change name, photo, description"),
      can_manage_call: z.boolean().default(false).describe("May manage voice chats"),
    },
    safe(async (args) => {
      const client = await getClient();
      const channel = await client.getInputEntity(args.chat);
      const user = await client.getInputEntity(args.user);
      await client.invoke(
        new Api.channels.EditAdmin({
          channel,
          user_id: user,
          admin_rights: new Api.ChatAdminRights({
            delete_messages: args.can_delete_messages,
            ban_users: args.can_ban_users,
            invite_users: args.can_invite_users,
            pin_messages: args.can_pin_messages,
            change_info: args.can_change_info,
            manage_call: args.can_manage_call,
          }),
        })
      );
      return { ok: true, chat: args.chat, user: args.user, admin: true };
    })
  );
}
