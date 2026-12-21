import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { TelegramClient, Api } from "telegram";
import { StringSession } from "telegram/sessions/index.js";
import { promises as fs } from "node:fs";
import { z } from "zod";

const ok = (data) => ({
  content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
});

// One client for the whole process: a user session is expensive to open and the
// transport is stateless, so the connection is reused and reopened when it drops.
let cachedClient = null;

async function getClient() {
  const apiId = process.env.TELEGRAM_API_ID;
  const apiHash = process.env.TELEGRAM_API_HASH;
  const session = process.env.TELEGRAM_SESSION;

  if (!apiId) throw new Error("Missing TELEGRAM_API_ID in environment variables.");
  if (!apiHash) throw new Error("Missing TELEGRAM_API_HASH in environment variables.");
  if (!session) throw new Error("Missing TELEGRAM_SESSION in environment variables.");

  if (cachedClient && cachedClient.connected) return cachedClient;

  const client = new TelegramClient(new StringSession(session), Number(apiId), apiHash, {
    connectionRetries: 3,
  });
  await client.connect();
  cachedClient = client;
  return client;
}

// Every handler goes through this, so a Telegram error comes back as a readable
// tool result instead of a JSON-RPC failure the model cannot act on.
function safe(fn) {
  return async (args) => {
    try {
      return ok(await fn(args));
    } catch (error) {
      return ok({ ok: false, error: error.message || String(error) });
    }
  };
}


// Media saved by save_media_file lives here. /tmp is ephemeral on Render, and the
// files are removed as soon as they are sent, so nothing accumulates.
const MEDIA_DIR = "/tmp/mcp-media";
const MEDIA_TTL_MS = 60 * 60 * 1000;

function extensionFor(mime) {
  const map = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "video/mp4": ".mp4",
    "audio/mpeg": ".mp3",
    "audio/ogg": ".ogg",
    "application/pdf": ".pdf",
  };
  return map[mime] || "";
}

function mimeOf(message) {
  return (
    message?.document?.mimeType ||
    message?.photo?.mimeType ||
    (message?.photo ? "image/jpeg" : "") ||
    "application/octet-stream"
  );
}

async function sweepMediaDir() {
  try {
    const entries = await fs.readdir(MEDIA_DIR);
    const now = Date.now();
    for (const name of entries) {
      const full = `${MEDIA_DIR}/${name}`;
      try {
        const stat = await fs.stat(full);
        if (now - stat.mtimeMs > MEDIA_TTL_MS) await fs.unlink(full);
      } catch {
        // A file that vanished between readdir and stat is fine.
      }
    }
  } catch {
    // No directory yet.
  }
}

function messageSummary(m) {
  return {
    id: m.id,
    date: m.date ? new Date(m.date * 1000).toISOString() : null,
    text: m.message || "",
    out: Boolean(m.out),
    sender_id: m.senderId ? String(m.senderId) : null,
    pinned: Boolean(m.pinned),
    media: m.media ? m.media.className || "media" : null,
  };
}

function dialogSummary(d) {
  return {
    id: d.id ? String(d.id) : null,
    name: d.name || null,
    username: d.entity?.username || null,
    is_user: Boolean(d.isUser),
    is_group: Boolean(d.isGroup),
    is_channel: Boolean(d.isChannel),
    unread: d.unreadCount || 0,
    last_message: d.message ? messageSummary(d.message) : null,
  };
}

export function createTelegramPersonalServer() {
  const server = new McpServer({ name: "telegram-personal-mcp", version: "1.0.0" });

  // ---------- read ----------

  server.tool(
    "list_dialogs",
    "List your Telegram chats and personal DMs, newest first, with the last message in each",
    {
      limit: z.number().int().min(1).max(100).default(30).describe("How many chats to return"),
      archived: z.boolean().default(false).describe("Read the archived folder instead of the main list"),
    },
    safe(async ({ limit, archived }) => {
      const client = await getClient();
      const dialogs = await client.getDialogs({ limit, archived });
      return { ok: true, count: dialogs.length, dialogs: dialogs.map(dialogSummary) };
    })
  );

  server.tool(
    "get_dialog_info",
    "Get details of one chat: name, type, username, member count, unread count",
    { chat: z.string().describe("Username (@name), phone, or numeric id of the chat") },
    safe(async ({ chat }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      let participants = null;
      try {
        const users = await client.getParticipants(entity, { limit: 0 });
        participants = users.length || null;
      } catch {
        participants = null;
      }
      return {
        ok: true,
        id: String(entity.id),
        name: entity.title || [entity.firstName, entity.lastName].filter(Boolean).join(" ") || null,
        username: entity.username || null,
        phone: entity.phone || null,
        kind: entity.className,
        participants,
      };
    })
  );

  server.tool(
    "get_dm_history",
    "Read the message history of one personal DM or chat, newest first",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      limit: z.number().int().min(1).max(200).default(30).describe("How many messages"),
      before_id: z.number().int().optional().describe("Return messages older than this message id"),
    },
    safe(async ({ chat, limit, before_id }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      const messages = await client.getMessages(entity, {
        limit,
        ...(before_id ? { offsetId: before_id } : {}),
      });
      return { ok: true, count: messages.length, messages: messages.map(messageSummary) };
    })
  );

  server.tool(
    "get_message",
    "Get one message by its id from a chat",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      message_id: z.number().int().describe("The message id"),
    },
    safe(async ({ chat, message_id }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      const message = await client.getMessages(entity, { ids: [message_id] });
      const found = message?.[0];
      if (!found) return { ok: false, error: "Message not found." };
      return { ok: true, message: messageSummary(found) };
    })
  );

  server.tool(
    "search_messages",
    "Search your personal DMs for a word or phrase. Scans your recent chats, not the whole account",
    {
      query: z.string().min(1).describe("Text to search for"),
      limit: z.number().int().min(1).max(50).default(20).describe("Maximum results"),
      chats_to_scan: z.number().int().min(1).max(100).default(30).describe("How many recent chats to scan"),
    },
    safe(async ({ query, limit, chats_to_scan }) => {
      const client = await getClient();
      const dialogs = await client.getDialogs({ limit: chats_to_scan });
      const hits = [];
      for (const dialog of dialogs) {
        if (hits.length >= limit) break;
        try {
          const messages = await client.getMessages(dialog.entity, { search: query, limit: 5 });
          for (const message of messages) {
            hits.push({ chat: dialog.name, chat_id: String(dialog.id), ...messageSummary(message) });
            if (hits.length >= limit) break;
          }
        } catch {
          // A chat we cannot read (left group, blocked) must not stop the search.
        }
      }
      return { ok: true, count: hits.length, scanned: dialogs.length, messages: hits };
    })
  );

  server.tool(
    "search_in_chat",
    "Search inside one chat for a word or phrase",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      query: z.string().min(1).describe("Text to search for"),
      limit: z.number().int().min(1).max(100).default(20).describe("Maximum results"),
    },
    safe(async ({ chat, query, limit }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      const messages = await client.getMessages(entity, { search: query, limit });
      return { ok: true, count: messages.length, messages: messages.map(messageSummary) };
    })
  );

  server.tool(
    "list_unread",
    "List chats that have unread messages",
    { limit: z.number().int().min(1).max(100).default(30).describe("How many chats to inspect") },
    safe(async ({ limit }) => {
      const client = await getClient();
      const dialogs = await client.getDialogs({ limit });
      const unread = dialogs.filter((d) => (d.unreadCount || 0) > 0);
      return { ok: true, count: unread.length, dialogs: unread.map(dialogSummary) };
    })
  );

  server.tool(
    "list_contacts",
    "List your Telegram contacts",
    { limit: z.number().int().min(1).max(500).default(100).describe("How many contacts") },
    safe(async ({ limit }) => {
      const client = await getClient();
      const result = await client.invoke(new Api.contacts.GetContacts({ hash: BigInt(0) }));
      const users = (result.users || []).slice(0, limit);
      return {
        ok: true,
        count: users.length,
        contacts: users.map((u) => ({
          id: String(u.id),
          name: [u.firstName, u.lastName].filter(Boolean).join(" "),
          username: u.username || null,
          phone: u.phone || null,
        })),
      };
    })
  );

  server.tool(
    "get_pinned_messages",
    "List the pinned messages of a chat",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      limit: z.number().int().min(1).max(200).default(100).describe("How many recent messages to inspect"),
    },
    safe(async ({ chat, limit }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      const messages = await client.getMessages(entity, { limit });
      const pinned = messages.filter((m) => m.pinned);
      return { ok: true, count: pinned.length, messages: pinned.map(messageSummary) };
    })
  );

  server.tool(
    "list_media_in_chat",
    "List photos and videos in a chat",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      limit: z.number().int().min(1).max(100).default(20).describe("How many media messages"),
    },
    safe(async ({ chat, limit }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      const messages = await client.getMessages(entity, {
        limit,
        filter: new Api.InputMessagesFilterPhotoVideo(),
      });
      return { ok: true, count: messages.length, messages: messages.map(messageSummary) };
    })
  );

  server.tool(
    "download_media",
    "Download the media attached to one message. Returns base64 for files up to 2 MB, otherwise only the file details",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      message_id: z.number().int().describe("The message id"),
    },
    safe(async ({ chat, message_id }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      const [message] = await client.getMessages(entity, { ids: [message_id] });
      if (!message?.media) return { ok: false, error: "That message has no media." };

      const buffer = await client.downloadMedia(message, {});
      if (!buffer) return { ok: false, error: "Telegram returned no file." };

      const size = buffer.length;
      const base = { ok: true, size, message: messageSummary(message) };
      if (size > 2 * 1024 * 1024) {
        return { ...base, note: "File is larger than 2 MB, so the bytes are not included." };
      }
      return { ...base, base64: buffer.toString("base64") };
    })
  );

  server.tool(
    "save_media_file",
    "Download the media on one message to a temporary file on the server and return its path, size and mime type. Works for DMs, groups, channels and Saved Messages. Use the returned path with send_dm_file; the file is deleted automatically after it is sent, and anything older than an hour is swept on the next save",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      message_id: z.number().int().describe("The message id that carries the media"),
      max_mb: z.number().min(1).max(100).default(20).describe("Refuse files larger than this many megabytes"),
    },
    safe(async ({ chat, message_id, max_mb }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      const [message] = await client.getMessages(entity, { ids: [message_id] });
      if (!message?.media) return { ok: false, error: "That message has no media." };

      const buffer = await client.downloadMedia(message, {});
      if (!buffer) return { ok: false, error: "Telegram returned no file." };

      const size = buffer.length;
      if (size > max_mb * 1024 * 1024) {
        return { ok: false, error: `File is ${size} bytes, above the ${max_mb} MB cap.` };
      }

      await sweepMediaDir();
      await fs.mkdir(MEDIA_DIR, { recursive: true });

      const mime = mimeOf(message);
      const path = `${MEDIA_DIR}/${message.id}-${Date.now()}${extensionFor(mime)}`;
      await fs.writeFile(path, buffer);

      return {
        ok: true,
        path,
        size,
        mime,
        message: messageSummary(message),
        note: "Pass this path to send_dm_file. The file is removed after it is sent.",
      };
    })
  );

  // ---------- send ----------

  server.tool(
    "send_dm_message",
    "Send a text message as you to a person or chat",
    {
      to: z.string().describe("Username (@name), phone, or numeric id of the recipient"),
      text: z.string().min(1).describe("Message text"),
    },
    safe(async ({ to, text }) => {
      const client = await getClient();
      const entity = await client.getEntity(to);
      const sent = await client.sendMessage(entity, { message: text });
      return { ok: true, sent: messageSummary(sent) };
    })
  );

  server.tool(
    "reply_dm_message",
    "Reply to a specific message in a chat",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      message_id: z.number().int().describe("The message id to reply to"),
      text: z.string().min(1).describe("Reply text"),
    },
    safe(async ({ chat, message_id, text }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      const sent = await client.sendMessage(entity, { message: text, replyTo: message_id });
      return { ok: true, sent: messageSummary(sent) };
    })
  );

  server.tool(
    "forward_dm_message",
    "Forward messages from one chat to another",
    {
      from_chat: z.string().describe("Chat the messages are in"),
      message_ids: z.array(z.number().int()).min(1).describe("Message ids to forward"),
      to_chat: z.string().describe("Chat to forward to"),
    },
    safe(async ({ from_chat, message_ids, to_chat }) => {
      const client = await getClient();
      const from = await client.getEntity(from_chat);
      const to = await client.getEntity(to_chat);
      await client.forwardMessages(to, { messages: message_ids, fromPeer: from });
      return { ok: true, forwarded: message_ids.length };
    })
  );

  server.tool(
    "edit_dm_message",
    "Edit a message you sent",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      message_id: z.number().int().describe("The message id"),
      text: z.string().min(1).describe("New text"),
    },
    safe(async ({ chat, message_id, text }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      const edited = await client.editMessage(entity, { message: message_id, text });
      return { ok: true, edited: messageSummary(edited) };
    })
  );

  server.tool(
    "delete_dm_message",
    "Delete messages from a chat, for both sides",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      message_ids: z.array(z.number().int()).min(1).describe("Message ids to delete"),
    },
    safe(async ({ chat, message_ids }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      await client.deleteMessages(entity, message_ids, { revoke: true });
      return { ok: true, deleted: message_ids.length };
    })
  );

  server.tool(
    "mark_dm_read",
    "Mark a chat as read",
    { chat: z.string().describe("Username (@name), phone, or numeric id of the chat") },
    safe(async ({ chat }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      await client.markAsRead(entity);
      return { ok: true, chat };
    })
  );

  server.tool(
    "send_typing",
    "Show the typing indicator in a chat",
    { chat: z.string().describe("Username (@name), phone, or numeric id of the chat") },
    safe(async ({ chat }) => {
      const client = await getClient();
      const peer = await client.getInputEntity(chat);
      await client.invoke(new Api.messages.SetTyping({ peer, action: new Api.SendMessageTypingAction() }));
      return { ok: true, chat };
    })
  );

  server.tool(
    "send_dm_file",
    "Send a file or photo from a public URL, or from a path on the server",
    {
      to: z.string().describe("Username (@name), phone, or numeric id of the recipient"),
      file: z.string().min(1).describe("Public https URL, or an absolute path on the server"),
      caption: z.string().optional().describe("Optional caption"),
    },
    safe(async ({ to, file, caption }) => {
      const client = await getClient();
      const entity = await client.getEntity(to);
      try {
        const sent = await client.sendFile(entity, { file, caption: caption || "" });
        return { ok: true, sent: messageSummary(sent) };
      } finally {
        // A file handed over by save_media_file is temporary: drop it either way.
        if (typeof file === "string" && file.startsWith(`${MEDIA_DIR}/`)) {
          await fs.unlink(file).catch(() => {});
        }
      }
    })
  );

  // ---------- chat control ----------

  server.tool(
    "pin_dm_message",
    "Pin or unpin a message in a chat",
    {
      chat: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      message_id: z.number().int().describe("The message id"),
      unpin: z.boolean().default(false).describe("Set true to unpin instead of pin"),
    },
    safe(async ({ chat, message_id, unpin }) => {
      const client = await getClient();
      const entity = await client.getEntity(chat);
      if (unpin) await client.unpinMessage(entity, message_id);
      else await client.pinMessage(entity, message_id);
      return { ok: true, chat, message_id, pinned: !unpin };
    })
  );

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

  server.tool(
    "block_user",
    "Block or unblock a user",
    {
      user: z.string().describe("Username (@name), phone, or numeric id of the user"),
      block: z.boolean().default(true).describe("true blocks, false unblocks"),
    },
    safe(async ({ user, block }) => {
      const client = await getClient();
      const entity = await client.getInputEntity(user);
      if (block) await client.invoke(new Api.contacts.Block({ id: entity }));
      else await client.invoke(new Api.contacts.Unblock({ id: entity }));
      return { ok: true, user, blocked: block };
    })
  );

  server.tool(
    "list_archived_dialogs",
    "List chats in your archived folder",
    { limit: z.number().int().min(1).max(100).default(30).describe("How many chats") },
    safe(async ({ limit }) => {
      const client = await getClient();
      const dialogs = await client.getDialogs({ limit, archived: true });
      return { ok: true, count: dialogs.length, dialogs: dialogs.map(dialogSummary) };
    })
  );

  server.tool(
    "create_group",
    "Create a new group chat",
    {
      title: z.string().min(1).describe("Group name"),
      users: z.array(z.string()).default([]).describe("Usernames or ids to add right away"),
    },
    safe(async ({ title, users }) => {
      const client = await getClient();
      const created = await client.invoke(
        new Api.channels.CreateChannel({ title, about: "", megagroup: true })
      );
      let added = 0;
      if (users.length > 0) {
        const entities = [];
        for (const user of users) entities.push(await client.getInputEntity(user));
        await client.invoke(
          new Api.channels.InviteToChannel({ channel: created.chats[0], users: entities })
        );
        added = entities.length;
      }
      return { ok: true, group_id: String(created.chats[0].id), title, added };
    })
  );

  server.tool(
    "add_group_member",
    "Add users to a group you own or administer",
    {
      group: z.string().describe("Username (@name) or numeric id of the group"),
      users: z.array(z.string()).min(1).describe("Usernames or ids to add"),
    },
    safe(async ({ group, users }) => {
      const client = await getClient();
      const channel = await client.getInputEntity(group);
      const entities = [];
      for (const user of users) entities.push(await client.getInputEntity(user));
      await client.invoke(new Api.channels.InviteToChannel({ channel, users: entities }));
      return { ok: true, group, added: entities.length };
    })
  );

  return server;
}
