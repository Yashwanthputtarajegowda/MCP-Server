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

function registerSharedTelegramTools(server) {
  // --- Bot Profile & Command Menu ---
  server.tool("get_bot_info", "Get authenticated Telegram bot username, ID, and capabilities", {}, async () =>
    ok(await tgCall("getMe"))
  );

  server.tool("get_bot_commands", "List currently configured slash commands in the Telegram bot menu", {}, async () =>
    ok(await tgCall("getMyCommands"))
  );

  server.tool("set_bot_name", "Update the Telegram bot display name", {
    name: z.string(),
    language_code: z.string().optional(),
  }, async (args) => ok(await tgCall("setMyName", args)));

  server.tool("set_bot_description", "Update the Telegram bot About/Description text", {
    description: z.string(),
    language_code: z.string().optional(),
  }, async (args) => ok(await tgCall("setMyDescription", args)));

  // --- Reading & Sending Messages ---
  server.tool("check_messages", "Fetch recent incoming messages, sender info, Message IDs, and Chat IDs", {
    limit: z.number().min(1).max(100).default(15),
    offset: z.number().optional(),
  }, async ({ limit, offset }) => {
    const q = offset !== undefined ? `getUpdates?limit=${limit}&offset=${offset}` : `getUpdates?limit=${limit}`;
    return ok(await tgCall(q));
  });

  server.tool("send_message", "Send a plain text message (supports optional reply_to_message_id)", {
    chat_id: z.string(),
    text: z.string(),
    reply_to_message_id: z.number().optional(),
    disable_notification: z.boolean().optional(),
  }, async ({ chat_id, text, reply_to_message_id, disable_notification }) => ok(await tgCall("sendMessage", {
    chat_id,
    text,
    ...(reply_to_message_id ? { reply_parameters: { message_id: reply_to_message_id } } : {}),
    ...(disable_notification !== undefined ? { disable_notification } : {}),
  })));

  server.tool("reply_to_message", "Quote-reply directly to a specific message_id in a chat or group", {
    chat_id: z.string(),
    message_id: z.number(),
    text: z.string(),
  }, async ({ chat_id, message_id, text }) => ok(await tgCall("sendMessage", {
    chat_id,
    text,
    reply_parameters: { message_id },
  })));

  server.tool("send_formatted_message", "Send HTML formatted message with optional inline URL button", {
    chat_id: z.string(),
    html_text: z.string(),
    button_text: z.string().optional(),
    button_url: z.string().url().optional(),
    reply_to_message_id: z.number().optional(),
  }, async ({ chat_id, html_text, button_text, button_url, reply_to_message_id }) => {
    const payload = {
      chat_id,
      text: html_text,
      parse_mode: "HTML",
      ...(reply_to_message_id ? { reply_parameters: { message_id: reply_to_message_id } } : {}),
    };
    if (button_text && button_url) {
      payload.reply_markup = { inline_keyboard: [[{ text: button_text, url: button_url }]] };
    }
    return ok(await tgCall("sendMessage", payload));
  });

  server.tool("set_message_reaction", "Add an emoji reaction (e.g. 👍, ❤️, 🔥, 🎉) to a message", {
    chat_id: z.string(),
    message_id: z.number(),
    emoji: z.string().default("👍"),
    is_big: z.boolean().default(false),
  }, async ({ chat_id, message_id, emoji, is_big }) => ok(await tgCall("setMessageReaction", {
    chat_id,
    message_id,
    reaction: [{ type: "emoji", emoji }],
    is_big,
  })));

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

  // --- Media, Files, Location & Polls ---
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

  server.tool("get_file_download_url", "Resolve a Telegram file_id from incoming media to a direct downloadable HTTPS URL", {
    file_id: z.string(),
  }, async ({ file_id }) => {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    const data = await tgCall(`getFile?file_id=${encodeURIComponent(file_id)}`);
    if (!data?.result?.file_path) return ok(data);
    return ok({
      ...data.result,
      download_url: `https://api.telegram.org/file/bot${token}/${data.result.file_path}`,
    });
  });

  server.tool("send_location", "Send a geographic location pin", {
    chat_id: z.string(),
    latitude: z.number(),
    longitude: z.number(),
  }, async (args) => ok(await tgCall("sendLocation", args)));

  server.tool("send_poll", "Create and send an interactive poll or quiz", {
    chat_id: z.string(),
    question: z.string(),
    options: z.array(z.string()).min(2).max(10),
    is_anonymous: z.boolean().default(true),
    allows_multiple_answers: z.boolean().default(false),
  }, async (args) => ok(await tgCall("sendPoll", args)));

  // --- Pinning, Group/Channel Moderation & Invite Links ---
  server.tool("pin_message", "Pin a message in a group or channel", {
    chat_id: z.string(),
    message_id: z.number(),
    disable_notification: z.boolean().default(false),
  }, async (args) => ok(await tgCall("pinChatMessage", args)));

  server.tool("unpin_message", "Unpin a specific pinned message", {
    chat_id: z.string(),
    message_id: z.number(),
  }, async (args) => ok(await tgCall("unpinChatMessage", args)));

  server.tool("unpin_all_messages", "Unpin all pinned messages in a chat, group, or channel", {
    chat_id: z.string(),
  }, async (args) => ok(await tgCall("unpinAllChatMessages", args)));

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

  server.tool("get_chat_member", "Check membership status and permissions of a specific user in a group/channel", {
    chat_id: z.string(),
    user_id: z.number(),
  }, async (args) => ok(await tgCall("getChatMember", args)));

  server.tool("restrict_chat_member", "Mute or restrict a user's permissions in a supergroup (set can_send_messages=false to mute)", {
    chat_id: z.string(),
    user_id: z.number(),
    can_send_messages: z.boolean().default(false),
    can_send_media: z.boolean().default(false),
    until_date: z.number().optional().describe("Unix timestamp when restriction lifts (0 = forever)"),
  }, async ({ chat_id, user_id, can_send_messages, can_send_media, until_date }) => ok(await tgCall("restrictChatMember", {
    chat_id,
    user_id,
    permissions: {
      can_send_messages,
      can_send_audios: can_send_media,
      can_send_documents: can_send_media,
      can_send_photos: can_send_media,
      can_send_videos: can_send_media,
    },
    ...(until_date !== undefined ? { until_date } : {}),
  })));

  server.tool("promote_chat_member", "Promote or demote a user as administrator in a group or channel", {
    chat_id: z.string(),
    user_id: z.number(),
    can_manage_chat: z.boolean().default(true),
    can_post_messages: z.boolean().default(true),
    can_edit_messages: z.boolean().default(true),
    can_delete_messages: z.boolean().default(true),
    can_invite_users: z.boolean().default(true),
    can_pin_messages: z.boolean().default(true),
  }, async (args) => ok(await tgCall("promoteChatMember", args)));

  server.tool("ban_chat_member", "Ban a user from a group or channel", {
    chat_id: z.string(),
    user_id: z.number(),
  }, async (args) => ok(await tgCall("banChatMember", args)));

  server.tool("unban_chat_member", "Unban a previously banned user from a group or channel", {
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
    member_limit: z.number().optional(),
  }, async (args) => ok(await tgCall("createChatInviteLink", args)));

  server.tool("revoke_invite_link", "Revoke an existing invite link so it can no longer be used", {
    chat_id: z.string(),
    invite_link: z.string(),
  }, async (args) => ok(await tgCall("revokeChatInviteLink", args)));
}

export function createTelegramServer() {
  const server = new McpServer({ name: "telegram-mcp", version: "3.0.0" });

  registerSharedTelegramTools(server);

  server.tool("set_bot_commands", "Set the slash command menu (e.g. /start, /help) shown when users type /", {
    commands: z.array(z.object({
      command: z.string().describe("Command without slash e.g. start"),
      description: z.string().describe("Short description of the command"),
    })).min(1),
  }, async ({ commands }) => ok(await tgCall("setMyCommands", { commands })));

  server.tool("send_media_group", "Send an album of 2 to 10 photos/videos together in one message", {
    chat_id: z.string(),
    items: z.array(z.object({
      type: z.enum(["photo", "video"]).default("photo"),
      media_url: z.string().url(),
      caption: z.string().optional(),
    })).min(2).max(10),
  }, async ({ chat_id, items }) => ok(await tgCall("sendMediaGroup", {
    chat_id,
    media: items.map((it) => ({
      type: it.type,
      media: it.media_url,
      ...(it.caption ? { caption: it.caption } : {}),
    })),
  })));

  return server;
}

export function createSarvamTelegramServer() {
  const server = new McpServer({ name: "telegram-mcp-sarvam", version: "3.0.0" });

  registerSharedTelegramTools(server);

  server.tool("set_bot_commands", "Set the slash command menu (e.g. /start, /help) shown when users type /", {
    commands_json: z.string().describe("JSON array of command objects, e.g. [{\"command\":\"start\",\"description\":\"Start bot\"}]"),
  }, async ({ commands_json }) => {
    let commands;
    try {
      commands = JSON.parse(commands_json);
    } catch {
      throw new Error("Invalid commands_json: must be a valid JSON array.");
    }
    if (!Array.isArray(commands) || commands.length === 0) {
      throw new Error("commands_json must be a non-empty JSON array of {command, description} objects.");
    }
    return ok(await tgCall("setMyCommands", { commands }));
  });

  server.tool("send_media_group", "Send an album of 2 to 10 photos/videos together in one message", {
    chat_id: z.string(),
    items_json: z.string().describe("JSON array of 2 to 10 media items, e.g. [{\"type\":\"photo\",\"media_url\":\"https://...\",\"caption\":\"optional\"}]"),
  }, async ({ chat_id, items_json }) => {
    let items;
    try {
      items = JSON.parse(items_json);
    } catch {
      throw new Error("Invalid items_json: must be a valid JSON array.");
    }
    if (!Array.isArray(items) || items.length < 2 || items.length > 10) {
      throw new Error("items_json must be a JSON array containing 2 to 10 media items.");
    }
    return ok(await tgCall("sendMediaGroup", {
      chat_id,
      media: items.map((it) => ({
        type: it.type || "photo",
        media: it.media_url,
        ...(it.caption ? { caption: it.caption } : {}),
      })),
    }));
  });

  return server;
}
