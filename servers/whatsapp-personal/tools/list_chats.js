import { z } from "zod";
import { ok, safe, getSocket, chatList } from "../lib.js";

export function register(server) {
  server.tool(
    "whatsapp_list_chats",
    "List chats seen since the server started, newest activity first",
    { limit: z.number().int().min(1).max(100).default(30).describe("How many chats") },
    safe(async ({ limit }) => {
      await getSocket();
      const all = chatList();
      return { ok: true, count: Math.min(all.length, limit), chats: all.slice(0, limit) };
    })
  );
}
