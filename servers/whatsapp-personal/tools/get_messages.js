import { z } from "zod";
import { safe, getSocket, resolveJid, messagesFor } from "../lib.js";

export function register(server) {
  server.tool(
    "whatsapp_get_messages",
    "Read the messages of one chat that arrived since the server started",
    {
      chat: z.string().describe("Phone number with country code, or a full JID"),
      limit: z.number().int().min(1).max(200).default(30).describe("How many messages"),
    },
    safe(async ({ chat, limit }) => {
      await getSocket();
      const jid = await resolveJid(chat);
      const messages = messagesFor(jid, limit);
      return { ok: true, chat: jid, count: messages.length, messages };
    })
  );
}
