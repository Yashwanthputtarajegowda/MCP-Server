import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

async function tgCall(method, payload = null) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error("Missing TELEGRAM_BOT_TOKEN in environment variables.");
  const url = `https://api.telegram.org/bot${token}/${method}`;
  const res = payload
    ? await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) })
    : await fetch(url);
  return res.json();
}

const ok = (data) => ({ content: [{ type: "text", text: JSON.stringify(data, null, 2) }] });

export function createTelegramServer() {
  const server = new McpServer({ name: "telegram-mcp", version: "2.0.0" });

  server.tool("check_messages", "Fetch recent incoming messages and chat IDs", {
    limit: z.number().min(1).max(100).default(15),
  }, async ({ limit }) => ok(await tgCall(`getUpdates?limit=${limit}`)));

  server.tool("send_message", "Send a plain text message", {
    chat_id: z.string(),
    text: z.string(),
    disable_notification: z.boolean().optional(),
  }, async (args) => ok(await tgCall("sendMessage", args)));

  server.tool("send_formatted_message", "Send HTML formatted message with optional inline URL button", {
    chat_id: z.string(),
    html_text: z.string(),
    button_text: z.string().optional(),
    button_url: z.string().url().optional(),
  }, async ({ chat_id, html_text, button_text, button_url }) => {
    const payload = { chat_id, text: html_text, parse_mode: "HTML" };
    if (button_text && button_url) {
      payload.reply_markup = { inline_keyboard: [[{ text: button_text, url: button_url }]] };
    }
    return ok(await tgCall("sendMessage", payload));
  });

  server.tool("edit_message", "Edit an existing message sent by the bot", {
    chat_id: z.string(),
    message_id: z.number(),
    new_text: z.string(),
  }, async ({ chat_id, message_id, new_text }) => ok(await tgCall("editMessageText", { chat_id, message_id, text: new_text })));

  server.tool("delete_message", "Delete a message from a chat, group, or channel", {
    chat_id: z.string(),
    message_id: z.number(),
  }, async (args) => ok(await tgCall("deleteMessage", args)));

  server.tool("forward_message", "Forward a message between chats/channels", {
    chat_id: z.string(),
    from_chat_id: z.string(),
    message_id: z.number(),
  }, async (args) => ok(await tgCall("forwardMessage", args)));

  server.tool("copy_message", "Copy a message without Forwarded header", {
    chat_id: z.string(),
    from_chat_id: z.string(),
    message_id: z.number(),
  }, async (args) => ok(await tgCall("copyMessage", args)));

  server.tool("send_photo", "Send a photo via public HTTPS URL", {
    chat_id: z.string(),
    photo_url: z.string().url(),
    caption: z.string().optional(),
  }, async ({ chat_id, photo_url, caption }) => ok(await tgCall("sendPhoto", { chat_id, photo: photo_url, caption })));

  server.tool("send_video", "Send an MP4 video via public HTTPS URL", {
    chat_id: z.string(),
    video_url: z.string().url(),
    caption: z.string().optional(),
  }, async ({ chat_id, video_url, caption }) => ok(await tgCall("sendVideo", { chat_id, video: video_url, caption })));

  server.tool("send_audio", "Send an audio file (MP3/M4A) via public HTTPS URL", {
    chat_id: z.string(),
    audio_url: z.string().url(),
    caption: z.string().optional(),
  }, async ({ chat_id, audio_url, caption }) => ok(await tgCall("sendAudio", { chat_id, audio: audio_url, caption })));

  server.tool("send_document", "Send a PDF, APK, ZIP, or file via public HTTPS URL", {
    chat_id: z.string(),
    document_url: z.string().url(),
    caption: z.string().optional(),
  }, async ({ chat_id, document_url, caption }) => ok(await tgCall("sendDocument", { chat_id, document: document_url, caption })));

  server.tool("send_location", "Send a geographic location pin", {
    chat_id: z.string(),
    latitude: z.number(),
    longitude: z.number(),
  }, async (args) => ok(await tgCall("sendLocation", args)));

  server.tool("send_poll", "Create and send an interactive poll", {
    chat_id: z.string(),
    question: z.string(),
    options: z.array(z.string()).min(2).max(10),
    is_anonymous: z.boolean().default(true),
  }, async (args) => ok(await tgCall("sendPoll", args)));

  server.tool("pin_message", "Pin a message in a group or channel", {
    chat_id: z.string(),
    message_id: z.number(),
  }, async (args) => ok(await tgCall("pinChatMessage", args)));

  server.tool("unpin_message", "Unpin a pinned message", {
    chat_id: z.string(),
    message_id: z.number(),
  }, async (args) => ok(await tgCall("unpinChatMessage", args)));

  server.tool("get_chat_info", "Get chat, group, or channel details and member count", {
    chat_id: z.string(),
  }, async ({ chat_id }) => {
    const [info, count] = await Promise.all([
      tgCall("getChat", { chat_id }),
      tgCall("getChatMemberCount", { chat_id }),
    ]);
    return ok({ chat: info.result, member_count: count.result });
  });

  server.tool("get_chat_admins", "List all administrators in a group or channel", {
    chat_id: z.string(),
  }, async (args) => ok(await tgCall("getChatAdministrators", args)));

  server.tool("ban_chat_member", "Ban a user from a group or channel", {
    chat_id: z.string(),
    user_id: z.number(),
  }, async (args) => ok(await tgCall("banChatMember", args)));

  server.tool("unban_chat_member", "Unban a user from a group or channel", {
    chat_id: z.string(),
    user_id: z.number(),
  }, async (args) => ok(await tgCall("unbanChatMember", args)));

  server.tool("set_chat_title", "Update title of a group or channel", {
    chat_id: z.string(),
    title: z.string(),
  }, async (args) => ok(await tgCall("setChatTitle", args)));

  server.tool("set_chat_description", "Update bio/description of a group or channel", {
    chat_id: z.string(),
    description: z.string(),
  }, async (args) => ok(await tgCall("setChatDescription", args)));

  server.tool("create_invite_link", "Generate a new invite link for a group or channel", {
    chat_id: z.string(),
    name: z.string().optional(),
  }, async (args) => ok(await tgCall("createChatInviteLink", args)));

  return server;
}
