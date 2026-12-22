// Shared helpers for the telegram-personal tools.
import { TelegramClient, Api } from "telegram";
import { StringSession } from "telegram/sessions/index.js";
import { promises as fs } from "node:fs";

export const ok = (data) => ({
  content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
});

// One client for the whole process: a user session is expensive to open and the
// transport is stateless, so the connection is reused and reopened when it drops.
let cachedClient = null;

export async function getClient() {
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
export function safe(fn) {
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
export const MEDIA_DIR = "/tmp/mcp-media";
export const MEDIA_TTL_MS = 60 * 60 * 1000;

export function extensionFor(mime) {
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

export function mimeOf(message) {
  return (
    message?.document?.mimeType ||
    message?.photo?.mimeType ||
    (message?.photo ? "image/jpeg" : "") ||
    "application/octet-stream"
  );
}

export async function sweepMediaDir() {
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

// Telegram returns bigInt values in some responses; JSON.stringify throws on those.
export function toPlain(value) {
  return JSON.parse(
    JSON.stringify(value, (_key, v) => (typeof v === "bigint" ? v.toString() : v))
  );
}

export function buttonList(m) {
  const markup = m?.replyMarkup;
  if (!markup) return null;

  const rows = [];
  const pushRow = (buttons) => {
    if (!Array.isArray(buttons)) return;
    rows.push(
      buttons.map((b) => ({
        text: b.text || null,
        type: b.className || "button",
        data: b.data ? Buffer.from(b.data).toString("utf8") : null,
        data_base64: b.data ? Buffer.from(b.data).toString("base64") : null,
        url: b.url || null,
      }))
    );
  };

  if (markup.rows) markup.rows.forEach((r) => pushRow(r.buttons));
  else if (markup.className) pushRow([markup]);
  return rows.length ? rows : null;
}

export function messageSummary(m) {
  return {
    id: m.id,
    date: m.date ? new Date(m.date * 1000).toISOString() : null,
    text: m.message || "",
    out: Boolean(m.out),
    sender_id: m.senderId ? String(m.senderId) : null,
    pinned: Boolean(m.pinned),
    media: m.media ? m.media.className || "media" : null,
    buttons: buttonList(m),
  };
}

export function dialogSummary(d) {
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


export { Api, fs };
