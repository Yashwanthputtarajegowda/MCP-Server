import { z } from "zod";
import { Api, ok, getClient, safe } from "../lib.js";

export function register(server) {

  server.tool(
    "set_protected_content",
    "Block forwarding and saving of content in a channel or group",
    {
      chat: z.string().describe("Username (@name) or numeric id of the chat"),
      enabled: z.boolean().default(true).describe("true blocks forwarding, false allows it"),
    },
    safe(async ({ chat, enabled }) => {
      const client = await getClient();
      const peer = await client.getInputEntity(chat);
      await client.invoke(new Api.messages.ToggleNoForwards({ peer, enabled }));
      return { ok: true, chat, protected: enabled };
    })
  );
}
