import { z } from "zod";
import { NewMessage } from "telegram/events/index.js";
import { Api, getClient, safe } from "../lib.js";

export function register(server) {
  server.tool(
    "press_button",
    "Press an inline button in a bot's message as you. Give the button's label or its position, and the tool uses the button's own callback data",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the bot or chat"),
      message_id: z.number().int().describe("The message id that holds the buttons"),
      button_text: z.string().optional().describe("Press the button whose label contains this text, for example 400MB"),
      button_index: z.number().int().min(0).optional().describe("Press the button at this position, counting from 0"),
      data: z.string().optional().describe("The exact callback data, if you already know it"),
      data_base64: z.string().optional().describe("The same data in base64"),
      wait_seconds: z.number().int().min(0).max(10).default(3).describe("How long to wait for the bot's follow-up message. 0 skips the wait"),
    },
    safe(async ({ chat, message_id, button_text, button_index, data, data_base64, wait_seconds }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);

      let bytes = null;
      let pressed = null;

      if (data_base64) bytes = Buffer.from(data_base64, "base64");
      else if (data) bytes = Buffer.from(data, "utf8");

      if (!bytes) {
        const [message] = await client.getMessages(entity, { ids: [message_id] });
        if (!message) return { ok: false, error: "Message not found." };

        const flat = [];
        for (const row of message.replyMarkup?.rows || []) {
          for (const button of row.buttons || []) flat.push(button);
        }
        if (!flat.length) return { ok: false, error: "This message has no inline buttons." };

        const listing = flat.map((b, i) => ({
          index: i,
          text: b.text || null,
          has_data: Boolean(b.data),
          url: b.url || null,
        }));

        let chosen = null;
        if (button_text) {
          chosen = flat.find((b) => (b.text || "").toLowerCase().includes(button_text.toLowerCase()));
        } else if (button_index !== undefined) {
          chosen = flat[button_index];
        } else {
          return { ok: false, error: "Give button_text or button_index.", available: listing };
        }

        if (!chosen) return { ok: false, error: "No button matched.", available: listing };
        if (!chosen.data) {
          return { ok: false, error: "That button carries no callback data.", text: chosen.text, url: chosen.url || null, available: listing };
        }

        bytes = Buffer.from(chosen.data);
        pressed = chosen.text || null;
      }

      const answer = await client.invoke(
        new Api.messages.GetBotCallbackAnswer({
          peer: entity,
          msgId: message_id,
          data: bytes,
        })
      );

      let botReply = null;
      if (wait_seconds > 0) {
        botReply = await new Promise((resolve) => {
          let settled = false;
          const finish = (value) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            try {
              client.removeEventHandler(handler);
            } catch {}
            resolve(value);
          };
          const timer = setTimeout(() => finish(null), wait_seconds * 1000);
          const handler = (event) => {
            const message = event?.message;
            if (!message) return;
            const repliesToUs = message.replyTo?.replyToMsgId === message_id;
            const follows = message.id > message_id && message.out === false;
            if (repliesToUs || follows) finish(message.message || "(no text)");
          };
          try {
            client.addEventHandler(handler, new NewMessage({}));
          } catch {
            finish(null);
          }
        });
      }

      return {
        ok: true,
        chat,
        message_id,
        pressed,
        data: bytes.toString("utf8"),
        alert: answer?.message || null,
        url: answer?.url || null,
        bot_reply: botReply,
      };
    })
  );
}
