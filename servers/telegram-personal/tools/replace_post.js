import { z } from "zod";
import { safe, getClient, messageSummary } from "../lib.js";

export function register(server) {
  server.tool(
    "replace_post",
    "Post a corrected message and delete the old one, in one call, so no edited tag appears",
    {
      chat: z.string().describe("Username (@name) or numeric id of the channel or chat"),
      old_message_id: z.number().int().describe("The message id to remove"),
      text: z.string().min(1).describe("Text of the new message"),
      link_preview: z.boolean().default(true).describe("Set false to send without a link preview card"),
    },
    safe(async ({ chat, old_message_id, text, link_preview }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);

      const sent = await client.sendMessage(entity, { message: text, linkPreview: link_preview });
      await client.deleteMessages(entity, [old_message_id], { revoke: true });

      return { ok: true, chat, deleted: old_message_id, posted: messageSummary(sent) };
    })
  );
}
