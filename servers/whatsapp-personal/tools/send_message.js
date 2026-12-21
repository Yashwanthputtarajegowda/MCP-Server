import { z } from "zod";
import { safe, getSocket, resolveJid, rememberOutgoing } from "../lib.js";

export function register(server) {
  server.tool(
    "whatsapp_send_message",
    "Send a WhatsApp text message as you",
    {
      to: z.string().describe("Phone number with country code, or a full JID"),
      text: z.string().min(1).describe("Message text"),
    },
    safe(async ({ to, text }) => {
      const sock = await getSocket();
      const jid = await resolveJid(to);
      const sent = await sock.sendMessage(jid, { text });
      rememberOutgoing(jid, sent?.key?.id, text);
      return { ok: true, to: jid, id: sent?.key?.id || null };
    })
  );
}
