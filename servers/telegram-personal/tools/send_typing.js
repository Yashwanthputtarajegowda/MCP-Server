import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "send_typing",
    "Show the typing indicator in a chat",
    { chat: z.string().describe("Username (@name), phone, or numeric id of the chat") },
    safe(async ({ chat }) => {
      const client = await getClient();
      const peer = await client.getInputEntity(chat);
      await client.invoke(new Api.messages.SetTyping({ peer, action: new Api.SendMessageTypingAction() }));
      return { ok: true, chat };
    })
  );
}
