import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "archive_dialog",
    "Archive or unarchive a chat",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      archive: z.boolean().default(true).describe("true archives, false moves it back to the main list"),
    },
    safe(async ({ chat, archive }) => {
      const client = await getClient();
      const peer = await client.getInputEntity(chat);
      await client.invoke(
        new Api.folders.EditPeerFolders({
          folderPeers: [new Api.InputFolderPeer({ peer, folderId: archive ? 1 : 0 })],
        })
      );
      return { ok: true, chat, archived: archive };
    })
  );
}
