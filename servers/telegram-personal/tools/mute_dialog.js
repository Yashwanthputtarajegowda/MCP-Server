import { z } from "zod";
import { Api, fs, ok, getClient, safe, messageSummary, dialogSummary, MEDIA_DIR, sweepMediaDir, extensionFor, mimeOf } from "../lib.js";

export function register(server) {
  server.tool(
    "mute_dialog",
    "Mute or unmute a chat",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      mute: z.boolean().default(true).describe("true mutes, false unmutes"),
    },
    safe(async ({ chat, mute }) => {
      const client = await getClient();
      const peer = await client.getInputEntity(chat);
      await client.invoke(
        new Api.account.UpdateNotifySettings({
          peer: new Api.InputNotifyPeer({ peer }),
          settings: new Api.InputPeerNotifySettings({
            silent: mute,
            muteUntil: mute ? 2147483647 : 0,
          }),
        })
      );
      return { ok: true, chat, muted: mute };
    })
  );
}
