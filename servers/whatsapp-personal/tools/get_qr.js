import { z } from "zod";
import { ok, safe, getSocket, connectionInfo } from "../lib.js";

export function register(server) {
  server.tool(
    "whatsapp_get_qr",
    "Start the WhatsApp connection and return the pairing QR to scan from the phone (WhatsApp → Linked devices). Call again for a fresh QR",
    { wait_seconds: z.number().int().min(1).max(30).default(8).describe("How long to wait for a QR before answering") },
    safe(async ({ wait_seconds }) => {
      await getSocket();
      const deadline = Date.now() + wait_seconds * 1000;
      while (Date.now() < deadline) {
        const info = connectionInfo();
        if (info.state === "open") return { ok: true, linked: true, state: info.state };
        if (info.qr) return { ok: true, linked: false, state: info.state, qr: info.qr };
        await new Promise((r) => setTimeout(r, 500));
      }
      const info = connectionInfo();
      return { ok: false, linked: false, state: info.state, error: info.error || "No QR yet, call again." };
    })
  );
}
