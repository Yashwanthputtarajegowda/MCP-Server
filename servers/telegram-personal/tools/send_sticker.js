import { z } from "zod";
import bigInt from "big-integer";
import { Api, safe, getClient, messageSummary } from "../lib.js";

export function register(server) {

  server.tool(
    "send_sticker",
    "Send a sticker from a public URL or a path on the server",
    {
      to: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      sticker: z.string().min(1).describe("Public https URL or absolute path to a .webp or .tgs file"),
    },
    safe(async ({ to, sticker }) => {
      const client = await getClient();
      const entity = await client.getEntity(to);
      const sent = await client.sendFile(entity, {
        file: sticker,
        attributes: [new Api.DocumentAttributeSticker({ alt: "", stickerset: new Api.InputStickerSetEmpty() })],
      });
      return { ok: true, sent: messageSummary(sent) };
    })
  );
}
