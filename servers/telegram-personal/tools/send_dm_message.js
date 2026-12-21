import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "send_dm_message",
    "Send a text message as you to a person or chat",
    {
      to: z.string().describe("Username (@name), phone, or numeric id of the recipient"),
      text: z.string().min(1).describe("Message text"),
    },
    safe(async ({ to, text }) => {
      const client = await getClient();
      const entity = await client.getEntity(to);
      const sent = await client.sendMessage(entity, { message: text });
      return { ok: true, sent: messageSummary(sent) };
    })
  );
}
