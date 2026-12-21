import { z } from "zod";
import { Api, safe, getClient } from "../lib.js";

export function register(server) {

  server.tool(
    "join_chat",
    "Join a group or channel by username or invite link",
    { chat: z.string().describe("Username (@name) or invite link") },
    safe(async ({ chat }) => {
      const client = await getClient();
      const channel = await client.getInputEntity(chat);
      const result = await client.invoke(new Api.channels.JoinChannel({ channel }));
      return { ok: true, joined: chat, updates: result.className };
    })
  );
}
