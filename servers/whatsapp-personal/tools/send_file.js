import { z } from "zod";
import { safe, getSocket, resolveJid, rememberOutgoing } from "../lib.js";

export function register(server) {
  server.tool(
    "whatsapp_send_file",
    "Send an image, video or document from a public URL or a path on the server",
    {
      to: z.string().describe("Phone number with country code, or a full JID"),
      file: z.string().min(1).describe("Public https URL or absolute path on the server"),
      caption: z.string().default("").describe("Optional caption"),
      kind: z.enum(["image", "video", "document"]).default("image").describe("How to send it"),
    },
    safe(async ({ to, file, caption, kind }) => {
      const sock = await getSocket();
      const jid = await resolveJid(to);
      const payload =
        kind === "image" ? { image: { url: file }, caption }
        : kind === "video" ? { video: { url: file }, caption }
        : { document: { url: file }, caption, fileName: file.split("/").pop() };
      const sent = await sock.sendMessage(jid, payload);
      rememberOutgoing(jid, sent?.key?.id, caption || file, kind);
      return { ok: true, to: jid, id: sent?.key?.id || null };
    })
  );
}
