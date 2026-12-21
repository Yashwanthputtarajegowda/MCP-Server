import { z } from "zod";
import { Api, safe, getClient } from "../lib.js";

export function register(server) {

  server.tool(
    "approve_join_request",
    "Approve a pending request to join a group or channel",
    {
      chat: z.string().describe("Username (@name) or numeric id of the group or channel"),
      user: z.string().describe("Username or id of the person asking to join"),
    },
    safe(async ({ chat, user }) => {
      const client = await getClient();
      const peer = await client.getInputEntity(chat);
      const userId = await client.getInputEntity(user);
      await client.invoke(new Api.messages.HideChatJoinRequest({ peer, approved: true, user_id: userId }));
      return { ok: true, chat, user, approved: true };
    })
  );
}
