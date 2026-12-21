import { safe, getSocket } from "../lib.js";

export function register(server) {
  server.tool(
    "whatsapp_logout",
    "Unlink this session from your WhatsApp account. Use with care",
    {},
    safe(async () => {
      const sock = await getSocket();
      await sock.logout();
      return { ok: true, unlinked: true };
    })
  );
}
