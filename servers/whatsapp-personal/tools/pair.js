import { z } from "zod";
import { safe, getSocket, waitForSocket, connectionInfo } from "../lib.js";

export function register(server) {
  server.tool(
    "whatsapp_pair",
    "Link the personal WhatsApp account with an 8-character code instead of a QR. Waits for the socket first, then asks WhatsApp for the code",
    {
      number: z.string().min(6).describe("Your WhatsApp number with country code, digits only"),
      retries: z.number().int().min(1).max(3).default(2).describe("How many times to try"),
    },
    safe(async ({ number, retries }) => {
      const digits = number.replace(/[^0-9]/g, "");
      if (!digits) throw new Error("Give the number with country code.");

      let last = null;
      for (let attempt = 1; attempt <= retries; attempt += 1) {
        await getSocket();
        const info = await waitForSocket(15000);
        if (info.state === "closed" || info.state === "logged_out") {
          last = info;
          continue;
        }
        const sock = await getSocket();
        try {
          const code = await sock.requestPairingCode(digits);
          return {
            ok: true,
            number: digits,
            pairing_code: code,
            attempt,
            next: "On the phone: WhatsApp → Settings → Linked devices → Link with phone number → type this code.",
          };
        } catch (error) {
          last = { state: info.state, error: error.message };
        }
      }
      return { ok: false, number: digits, last };
    })
  );
}
