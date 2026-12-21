import { z } from "zod";
import { Api, ok, getClient, safe } from "../lib.js";

export function register(server) {

  server.tool(
    "update_channel",
    "Change a channel's title, description or photo",
    {
      channel: z.string().describe("Username (@name) or numeric id of the channel"),
      title: z.string().optional().describe("New title"),
      about: z.string().optional().describe("New description"),
      photo_path: z.string().optional().describe("Absolute path on the server to a new photo"),
    },
    safe(async ({ channel, title, about, photo_path }) => {
      const client = await getClient();
      const entity = await client.getInputEntity(channel);
      const changed = [];
      if (title) {
        await client.invoke(new Api.channels.EditTitle({ channel: entity, title }));
        changed.push("title");
      }
      if (about !== undefined) {
        await client.invoke(new Api.messages.EditChatAbout({ peer: entity, about }));
        changed.push("about");
      }
      if (photo_path) {
        const uploaded = await client.uploadFile({ file: photo_path });
        await client.invoke(new Api.channels.EditPhoto({ channel: entity, photo: uploaded }));
        changed.push("photo");
      }
      return { ok: true, channel, changed };
    })
  );
}
