import {
  makeWASocket,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  Browsers,
  DisconnectReason,
} from "@whiskeysockets/baileys";
import { promises as fs } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";
import path from "node:path";

// Baileys writes its credentials to disk. On Render /tmp is the only writable
// place and it is wiped on restart, so the whole folder is exported as one base64
// blob for WHATSAPP_SESSION and restored on boot.
const AUTH_DIR = "/tmp/wa-auth";

export const ok = (data) => ({
  content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
});

// Every tool handler goes through this, so a WhatsApp error comes back as a
// readable tool result instead of a JSON-RPC failure.
export function safe(fn) {
  return async (args) => {
    try {
      return ok(await fn(args || {}));
    } catch (error) {
      return ok({ ok: false, error: error.message || String(error) });
    }
  };
}

const silentLogger = {
  level: "silent",
  child() {
    return silentLogger;
  },
  trace() {},
  debug() {},
  info() {},
  warn() {},
  error() {},
  fatal() {},
};

let ignoreEnvSession = false;
let reconnectAttempts = 0;
let socket = null;
let qrString = null;
let state = "idle"; // idle | qr | connecting | open | closed
let lastError = null;

// Recent messages kept in memory so reads work without a full history sync.
const MAX_PER_CHAT = 200;
const chats = new Map(); // jid -> { name, messages: [] }

function remember(message) {
  const jid = message.key?.remoteJid;
  if (!jid) return;
  const text =
    message.message?.conversation ||
    message.message?.extendedTextMessage?.text ||
    message.message?.imageMessage?.caption ||
    message.message?.videoMessage?.caption ||
    "";
  const chat = chats.get(jid) || { jid, name: null, messages: [] };
  chat.messages.unshift({
    id: message.key.id,
    from_me: Boolean(message.key.fromMe),
    timestamp: Number(message.messageTimestamp) || null,
    type: Object.keys(message.message || {})[0] || null,
    text,
  });
  if (chat.messages.length > MAX_PER_CHAT) chat.messages.length = MAX_PER_CHAT;
  chats.set(jid, chat);
}

export async function restoreSession() {
  if (ignoreEnvSession) return false;
  const blob = process.env.WHATSAPP_SESSION;
  if (!blob) return false;
  try {
    await fs.mkdir(AUTH_DIR, { recursive: true });

    // Current format: "gz:" + base64(gzip(creds.json)). Only creds.json is kept,
    // because the whole auth folder runs to thousands of lines and no environment
    // variable can hold that. Baileys re-registers the rest on connect.
    if (blob.startsWith("gz:")) {
      const json = gunzipSync(Buffer.from(blob.slice(3), "base64")).toString("utf8");
      await fs.writeFile(path.join(AUTH_DIR, "creds.json"), json);
      return true;
    }

    // Older format: base64 of a JSON map of every auth file.
    const files = JSON.parse(Buffer.from(blob, "base64").toString("utf8"));
    for (const [name, content] of Object.entries(files)) {
      await fs.writeFile(path.join(AUTH_DIR, name), content);
    }
    return true;
  } catch {
    return false;
  }
}

export async function exportSession() {
  try {
    const creds = await fs.readFile(path.join(AUTH_DIR, "creds.json"), "utf8");
    const gz = gzipSync(Buffer.from(creds, "utf8"), { level: 9 });
    return `gz:${gz.toString("base64")}`;
  } catch {
    return null;
  }
}

// Wipes the local auth folder and ignores WHATSAPP_SESSION for this process, so a
// logged-out or revoked session stops poisoning every new attempt with a 401.
export async function resetAuth() {
  try {
    if (socket) {
      try { socket.end(undefined); } catch {}
    }
  } finally {
    socket = null;
    qrString = null;
    state = "idle";
    lastError = null;
    ignoreEnvSession = true;
    await fs.rm(AUTH_DIR, { recursive: true, force: true });
  }
  return { cleared: true };
}


export async function diagnostics() {
  let baileys = "unknown";
  try {
    const pkg = await fs.readFile(new URL("../../node_modules/@whiskeysockets/baileys/package.json", import.meta.url), "utf8");
    baileys = JSON.parse(pkg).version;
  } catch {
    baileys = "unknown";
  }
  return {
    node: process.version,
    baileys,
    has_session_env: Boolean(process.env.WHATSAPP_SESSION),
    session_format: (process.env.WHATSAPP_SESSION || "").startsWith("gz:") ? "gz-creds" : process.env.WHATSAPP_SESSION ? "legacy-folder" : "none",
    auth_files: await fs.readdir(AUTH_DIR).catch(() => []),
    state,
    last_error: lastError,
    qr_available: Boolean(qrString),
    socket_present: Boolean(socket),
  };
}

// Waits until the socket is far enough along to ask for a pairing code.
export async function waitForSocket(timeoutMs = 15000) {
  await getSocket();
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (state === "open" || state === "qr") return connectionInfo();
    if (state === "closed" || state === "logged_out") break;
    await new Promise((r) => setTimeout(r, 500));
  }
  return connectionInfo();
}

export function connectionInfo() {
  return { state, qr: qrString, error: lastError, chats_tracked: chats.size };
}

export async function getSocket() {
  if (socket && (state === "open" || state === "qr" || state === "connecting")) return socket;

  await restoreSession();
  const { state: authState, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion();

  socket = makeWASocket({
    auth: authState,
    version,
    logger: silentLogger,
    browser: Browsers.ubuntu("Chrome"),
    syncFullHistory: false,
    markOnlineOnConnect: false,
    printQRInTerminal: false,
  });

  state = "connecting";
  socket.ev.on("creds.update", saveCreds);
  socket.ev.on("messages.upsert", ({ messages }) => {
    for (const message of messages) remember(message);
  });
  socket.ev.on("connection.update", (update) => {
    if (update.qr) {
      qrString = update.qr;
      state = "qr";
    }
    if (update.connection === "open") {
      state = "open";
      reconnectAttempts = 0;
      qrString = null;
      lastError = null;
    }
    if (update.connection === "close") {
      const code = update.lastDisconnect?.error?.output?.statusCode;
      lastError = {
        message: update.lastDisconnect?.error?.message || "connection closed",
        statusCode: code ?? null,
        at: new Date().toISOString(),
      };
      socket = null;

      if (code === DisconnectReason.loggedOut) {
        state = "logged_out";
        return;
      }

      // 515 means "restart required": WhatsApp closes the stream right after the
      // handshake and expects a fresh connection. Not reconnecting here is why the
      // pairing never completed.
      if (code === DisconnectReason.restartRequired || code === 515) {
        state = "connecting";
        setTimeout(() => {
          getSocket().catch((error) => {
            lastError = { message: error.message, statusCode: null, at: new Date().toISOString() };
          });
        }, 200);
        return;
      }

      state = "closed";
      if (reconnectAttempts < 5) {
        reconnectAttempts += 1;
        setTimeout(() => {
          getSocket().catch(() => {});
        }, 2000 * reconnectAttempts);
      }
    }
  });

  return socket;
}

// Accepts a phone number or a full JID and returns a JID Baileys understands.
export async function resolveJid(input) {
  const value = String(input).trim();
  if (value.includes("@")) return value;
  const digits = value.replace(/[^0-9]/g, "");
  if (!digits) throw new Error("Give a phone number with country code, or a full JID.");
  const sock = await getSocket();
  const [result] = (await sock.onWhatsApp(digits)) || [];
  if (!result?.exists) throw new Error(`${digits} is not on WhatsApp.`);
  return result.jid;
}

export function chatList() {
  return [...chats.values()].map((chat) => ({
    jid: chat.jid,
    last: chat.messages[0] || null,
    count: chat.messages.length,
  }));
}

export function messagesFor(jid, limit) {
  const chat = chats.get(jid);
  if (!chat) return [];
  return chat.messages.slice(0, limit);
}

export function rememberOutgoing(jid, id, text, type = "conversation") {
  const chat = chats.get(jid) || { jid, name: null, messages: [] };
  chat.messages.unshift({
    id,
    from_me: true,
    timestamp: Math.floor(Date.now() / 1000),
    type,
    text,
  });
  chats.set(jid, chat);
}
