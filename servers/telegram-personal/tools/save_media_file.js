import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "save_media_file",
    "Download the media on one message to a temporary file on the server and return its path, size and mime type. Works for DMs, groups, channels and Saved Messages. Use the returned path with send_dm_file; the file is deleted automatically after it is sent, and anything older than an hour is swept on the next save",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      message_id: z.number().int().describe("The message id that carries the media"),
      max_mb: z.number().min(1).max(100).default(20).describe("Refuse files larger than this many megabytes"),
    },
    safe(async ({ chat, message_id, max_mb }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      const [message] = await client.getMessages(entity, { ids: [message_id] });
      if (!message?.media) return { ok: false, error: "That message has no media." };

      const buffer = await client.downloadMedia(message, {});
      if (!buffer) return { ok: false, error: "Telegram returned no file." };

      const size = buffer.length;
      if (size > max_mb * 1024 * 1024) {
        return { ok: false, error: `File is ${size} bytes, above the ${max_mb} MB cap.` };
      }

      await sweepMediaDir();
      await fs.mkdir(MEDIA_DIR, { recursive: true });

      const mime = mimeOf(message);
      const path = `${MEDIA_DIR}/${message.id}-${Date.now()}${extensionFor(mime)}`;
      await fs.writeFile(path, buffer);

      return {
        ok: true,
        path,
        size,
        mime,
        message: messageSummary(message),
        note: "Pass this path to send_dm_file. The file is removed after it is sent.",
      };
    })
  );
}
