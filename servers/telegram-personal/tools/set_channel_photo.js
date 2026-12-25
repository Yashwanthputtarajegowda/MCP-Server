import { z } from "zod";
import { Api, safe, getClient } from "../lib.js";

export function register(server) {
  server.tool(
    "set_channel_photo",
    "Use the photo of an existing message as the channel photo",
    {
      channel: z.string().describe("Username (@name) or numeric id of the channel"),
      from_chat: z.string().describe("Chat that holds the message with the photo"),
      message_id: z.number().int().describe("The message id with the photo"),
    },
    safe(async ({ channel, from_chat, message_id }) => {
      const client = await getClient();
      const target = await client.getInputEntity(channel);
      const source = await client.getEntity(from_chat);

      const [message] = await client.getMessages(source, { ids: [message_id] });
      if (!message) return { ok: false, error: "Message not found." };
      if (!message.media) return { ok: false, error: "That message has no photo." };

      const bytes = await client.downloadMedia(message, {});
      if (!bytes) return { ok: false, error: "Could not download the photo." };

      const uploaded = await client.uploadFile({ file: bytes });
      await client.invoke(new Api.channels.EditPhoto({ channel: target, photo: uploaded }));

      return { ok: true, channel, from_chat, message_id, changed: "photo" };
    })
  );
}
