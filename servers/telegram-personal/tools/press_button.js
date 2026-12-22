import { z } from "zod";
import { Api, getClient, safe } from "../lib.js";

export function register(server) {
  server.tool(
    "press_button",
    "Press an inline button in a bot's message as you, and return the bot's answer. Use the button's callback data",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the bot or chat"),
      message_id: z.number().int().describe("The message id that holds the buttons"),
      data: z.string().describe("The callback data of the button, exactly as get_message returns it in buttons[].data"),
      data_base64: z.string().optional().describe("Use this instead if the data is not plain text; take it from buttons[].data_base64"),
      wait_seconds: z.number().int().min(1).max(15).default(5).describe("How long to wait for the bot's answer"),
    },
    safe(async ({ chat, message_id, data, data_base64, wait_seconds }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);

      const bytes = data_base64 ? Buffer.from(data_base64, "base64") : Buffer.from(data, "utf8");
      const answer = await client.invoke(
        new Api.messages.GetBotCallbackAnswer({
          peer: entity,
          msgId: message_id,
          data: bytes,
        })
      );

      let followUp = null;
      if (wait_seconds > 0) {
        followUp = await new Promise((resolve) => {
          const timer = setTimeout(() => resolve(null), wait_seconds * 1000);
          const handler = (event) => {
            const message = event.message;
            if (!message || message.replyTo?.replyToMsgId !== message_id) return;
            clearTimeout(timer);
            client.removeEventHandler(handler);
            resolve(message.message || "(no text)");
          };
          client.addEventHandler(handler, new Api.UpdateNewMessage({}));
        });
      }

      return {
        ok: true,
        chat,
        message_id,
        data,
        alert: answer?.message || null,
        url: answer?.url || null,
        cached: Boolean(answer?.cacheTime),
        bot_reply: followUp,
      };
    })
  );
}
