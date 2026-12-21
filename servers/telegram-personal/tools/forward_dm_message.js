import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "forward_dm_message",
    "Forward messages from one chat to another",
    {
      from_chat: z.string().describe("Chat the messages are in"),
      message_ids: z.array(z.number().int()).min(1).describe("Message ids to forward"),
      to_chat: z.string().describe("Chat to forward to"),
    },
    safe(async ({ from_chat, message_ids, to_chat }) => {
      const client = await getClient();
      const from = await client.getEntity(from_chat);
      const to = await client.getEntity(to_chat);
      await client.forwardMessages(to, { messages: message_ids, fromPeer: from });
      return { ok: true, forwarded: message_ids.length };
    })
  );
}
