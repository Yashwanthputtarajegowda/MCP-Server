import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "download_media",
    "Download the media attached to one message. Returns base64 for files up to 2 MB, otherwise only the file details",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      message_id: z.number().int().describe("The message id"),
    },
    safe(async ({ chat, message_id }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      const [message] = await client.getMessages(entity, { ids: [message_id] });
      if (!message?.media) return { ok: false, error: "That message has no media." };

      const buffer = await client.downloadMedia(message, {});
      if (!buffer) return { ok: false, error: "Telegram returned no file." };

      const size = buffer.length;
      const base = { ok: true, size, message: messageSummary(message) };
      if (size > 2 * 1024 * 1024) {
        return { ...base, note: "File is larger than 2 MB, so the bytes are not included." };
      }
      return { ...base, base64: buffer.toString("base64") };
    })
  );
}
