import { z } from "zod";
import { Api, safe, getClient } from "../lib.js";

export function register(server) {

  server.tool(
    "set_group_ttl",
    "Set auto-delete for new messages in a group or channel, in seconds. 0 turns it off",
    {
      chat: z.string().describe("Username (@name) or numeric id of the chat"),
      seconds: z.number().int().min(0).max(31536000).default(0).describe("0 disables auto-delete"),
    },
    safe(async ({ chat, seconds }) => {
      const client = await getClient();
      const entity = await client.getInputEntity(chat);
      await client.invoke(new Api.messages.SetHistoryTTL({ peer: entity, period: seconds }));
      return { ok: true, chat, auto_delete_seconds: seconds };
    })
  );
}
