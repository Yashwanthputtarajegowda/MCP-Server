import { z } from "zod";
import bigInt from "big-integer";
import { Api, safe, getClient, messageSummary } from "../lib.js";

export function register(server) {

  server.tool(
    "send_album",
    "Send several photos or files as one album",
    {
      to: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      files: z.array(z.string().min(1)).min(2).max(10).describe("Public https URLs or absolute paths"),
      caption: z.string().default("").describe("Caption for the album"),
    },
    safe(async ({ to, files, caption }) => {
      const client = await getClient();
      const entity = await client.getEntity(to);
      const sent = await client.sendFile(entity, { file: files, caption });
      return { ok: true, count: Array.isArray(sent) ? sent.length : 1 };
    })
  );
}
