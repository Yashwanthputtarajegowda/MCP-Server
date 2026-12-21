import { safe, resetAuth, connectionInfo } from "../lib.js";

export function register(server) {
  server.tool(
    "whatsapp_reset",
    "Clear a broken or logged-out WhatsApp session and start clean. Use this when pairing fails with 401 or Connection Failure",
    {},
    safe(async () => {
      await resetAuth();
      return { ok: true, ...connectionInfo(), next: "Run whatsapp_pair now for a fresh code." };
    })
  );
}
