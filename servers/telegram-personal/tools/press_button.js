import { z } from "zod";
import { Api, getClient, safe } from "../lib.js";

export function register(server) {
  server.tool(
    "press_button",
    "Press an inline button in a bot's message as you, and return the bot's answer. Use the button's callback data",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the bot or chat"),
      message_id: z.number().int().describe("The message id that holds the buttons"),
      data: z.string().optional().describe("The callback data of the button. Leave it out and use button_text or button_index instead"),
      data_base64: z.string().optional().describe("The same data in base64, if the plain form is unreadable"),
      button_text: z.string().optional().describe("Press the button whose label contains this text, for example 400MB"),
      button_index: z.number().int().min(0).optional().describe("Press the button at this position, counting from 0"),
      wait_seconds: z.number().int().min(1).max(15).default(5).describe("How long to wait for the bot's answer"),
    },
    safe(async ({ chat, message_id, data, data_base64, button_text, button_index, wait_seconds }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);

      let bytes = null;
      let chosen = null;

      if (data_base64) bytes = Buffer.from(data_base64, "base64");
      else if (data) bytes = Buffer.from(data, "utf8");

      // No data given: read the message, find the button and use its own data.
      if (!bytes) {
        const [message] = await client.getMessages(entity, { ids: [message_id] });
        if (!message) return { ok: false, error: "Message not found." };
        const flat = [];
        for (const row of message.replyMarkup?.rows || []) {
          for (const button of row.buttons || []) flat.push(button);
        }
        if (!flat.length) return { ok: false, error: "This message has no inline buttons." };

        if (button_text) {
          chosen = flat.find((b) => (b.text || "").toLowerCase().includes(button_text.toLowerCase()));
        } else if (button_index !== undefined) {
          chosen = flat[button_index];
        } else {
          return {
            ok: false,
            error: "Give data, button_text or button_index.",
            available: flat.map((b, i) => ({ index: i, text: b.text, has_data: Boolean(b.data), url: b.url || null })),
          };
        }

        if (!chosen) return { ok: false, error: "No button matched.", available: flat.map((b, i) => ({ index: i, text: b.text })) };
        if (!chosen.data) return { ok: false, error: "That button carries no callback data (it may be a URL button).", text: chosen.text, url: chosen.url || null };
        bytes = Buffer.from(chosen.data);
      }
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
        pressed: chosen ? chosen.text : null,
        data: bytes.toString("utf8"),
        alert: answer?.message || null,
        url: answer?.url || null,
        cached: Boolean(answer?.cacheTime),
        bot_reply: followUp,
      };
    })
  );
}
