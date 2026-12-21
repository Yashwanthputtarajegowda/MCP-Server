import { z } from "zod";
import { safe, getSocket } from "../lib.js";

export function register(server) {
  server.tool(
    "whatsapp_check_number",
    "Check whether a phone number is on WhatsApp and get its JID",
    { number: z.string().min(6).describe("Phone number with country code") },
    safe(async ({ number }) => {
      const sock = await getSocket();
      const digits = number.replace(/[^0-9]/g, "");
      const [result] = (await sock.onWhatsApp(digits)) || [];
      return { ok: Boolean(result?.exists), number: digits, jid: result?.jid || null };
    })
  );
}
