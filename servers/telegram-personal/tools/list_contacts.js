import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "list_contacts",
    "List your Telegram contacts",
    { limit: z.number().int().min(1).max(500).default(100).describe("How many contacts") },
    safe(async ({ limit }) => {
      const client = await getClient();
      const result = await client.invoke(new Api.contacts.GetContacts({ hash: BigInt(0) }));
      const users = (result.users || []).slice(0, limit);
      return {
        ok: true,
        count: users.length,
        contacts: users.map((u) => ({
          id: String(u.id),
          name: [u.firstName, u.lastName].filter(Boolean).join(" "),
          username: u.username || null,
          phone: u.phone || null,
        })),
      };
    })
  );
}
