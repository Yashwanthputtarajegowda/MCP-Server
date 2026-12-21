import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "block_user",
    "Block or unblock a user",
    {
      user: z.string().describe("Username (@name), phone, or numeric id of the user"),
      block: z.boolean().default(true).describe("true blocks, false unblocks"),
    },
    safe(async ({ user, block }) => {
      const client = await getClient();
      const entity = await client.getInputEntity(user);
      if (block) await client.invoke(new Api.contacts.Block({ id: entity }));
      else await client.invoke(new Api.contacts.Unblock({ id: entity }));
      return { ok: true, user, blocked: block };
    })
  );
}
