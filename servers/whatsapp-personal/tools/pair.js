import { z } from "zod";
import { safe, getSocket } from "../lib.js";

export function register(server) {
  server.tool(
    "whatsapp_pair",
    "Link the personal WhatsApp account with an 8-character code instead of a QR. Call it, then on the phone open WhatsApp → Linked devices → Link with phone number and type the code",
    { number: z.string().min(6).describe("Your WhatsApp number with country code, digits only") },
    safe(async ({ number }) => {
      const sock = await getSocket();
      const digits = number.replace(/[^0-9]/g, "");
      if (!digits) throw new Error("Give the number with country code.");
      const code = await sock.requestPairingCode(digits);
      return {
        ok: true,
        number: digits,
        pairing_code: code,
        next: "On the phone: WhatsApp → Settings → Linked devices → Link with phone number → type this code.",
      };
    })
  );
}
