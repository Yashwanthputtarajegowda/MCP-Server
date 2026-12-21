import { z } from "zod";
import bigInt from "big-integer";
import { Api, safe, getClient, messageSummary } from "../lib.js";

export function register(server) {

  server.tool(
    "get_message_link",
    "Get the t.me link for one message in a channel or group",
    {
      chat: z.string().describe("Username (@name) or numeric id of the chat"),
      message_id: z.number().int().describe("The message id"),
    },
    safe(async ({ chat, message_id }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      if (entity.username) {
        return { ok: true, link: `https://t.me/${entity.username}/${message_id}` };
      }
      const id = String(entity.id).replace(/^-100/, "");
      return { ok: true, link: `https://t.me/c/${id}/${message_id}` };
    })
  );
}
