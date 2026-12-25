import { z } from "zod";
import { Api, getClient, safe } from "../lib.js";

export function register(server) {
  server.tool(
    "leave_chat",
    "Leave a channel or group you are in",
    {
      chat: z.string().describe("Username (@name) or numeric id of the channel or group"),
    },
    safe(async ({ chat }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);

      if (entity.className === "Channel") {
        await client.invoke(new Api.channels.LeaveChannel({ channel: entity }));
      } else {
        await client.invoke(
          new Api.messages.DeleteChatUser({ chatId: entity.id, userId: "me" })
        );
      }

      return { ok: true, chat, left: true, title: entity.title || null };
    })
  );
}
