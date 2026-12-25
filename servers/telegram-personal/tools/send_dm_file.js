import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "send_dm_file",
    "Send a file or photo from a public URL, or from a path on the server",
    {
      to: z.string().describe("Username (@name), phone, or numeric id of the recipient"),
      file: z.string().min(1).describe("Public https URL, or an absolute path on the server"),
      caption: z.string().optional().describe("Optional caption"),
      link_preview: z.boolean().default(true).describe("Set false to send without a link preview card"),
    },
    safe(async ({ to, file, caption, link_preview }) => {
      const client = await getClient();
      const entity = await client.getEntity(to);
      try {
        const sent = await client.sendFile(entity, { file, caption: caption || "", linkPreview: link_preview });
        return { ok: true, sent: messageSummary(sent) };
      } finally {
        // A file handed over by save_media_file is temporary: drop it either way.
        if (typeof file === "string" && file.startsWith(`${MEDIA_DIR}/`)) {
          await fs.unlink(file).catch(() => {});
        }
      }
    })
  );
}
