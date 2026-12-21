import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "get_dialog_info",
    "Get details of one chat: name, type, username, member count, unread count",
    { chat: z.string().describe("Username (@name), phone, or numeric id of the chat") },
    safe(async ({ chat }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      let participants = null;
      try {
        const users = await client.getParticipants(entity, { limit: 0 });
        participants = users.length || null;
      } catch {
        participants = null;
      }
      return {
        ok: true,
        id: String(entity.id),
        name: entity.title || [entity.firstName, entity.lastName].filter(Boolean).join(" ") || null,
        username: entity.username || null,
        phone: entity.phone || null,
        kind: entity.className,
        participants,
      };
    })
  );
}
