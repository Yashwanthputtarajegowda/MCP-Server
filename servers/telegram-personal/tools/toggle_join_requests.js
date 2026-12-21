import { z } from "zod";
import { Api, safe, getClient } from "../lib.js";

export function register(server) {

  server.tool(
    "toggle_join_requests",
    "Require admin approval before new members can join a group or channel",
    {
      chat: z.string().describe("Username (@name) or numeric id of the group or channel"),
      enabled: z.boolean().default(true).describe("true requires approval, false lets anyone join"),
    },
    safe(async ({ chat, enabled }) => {
      const client = await getClient();
      const entity = await client.getInputEntity(chat);
      await client.invoke(new Api.channels.ToggleJoinRequest({ channel: entity, enabled }));
      return { ok: true, chat, join_requests: enabled };
    })
  );
}
