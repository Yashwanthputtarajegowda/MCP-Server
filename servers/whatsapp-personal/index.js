import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { register as getQr } from "./tools/get_qr.js";
import { register as diagnostics } from "./tools/diagnostics.js";
import { register as reset } from "./tools/reset.js";
import { register as pair } from "./tools/pair.js";
import { register as status } from "./tools/status.js";
import { register as sendMessage } from "./tools/send_message.js";
import { register as sendFile } from "./tools/send_file.js";
import { register as listChats } from "./tools/list_chats.js";
import { register as getMessages } from "./tools/get_messages.js";
import { register as checkNumber } from "./tools/check_number.js";
import { register as logout } from "./tools/logout.js";

export function createWhatsappPersonalServer() {
  const server = new McpServer({ name: "whatsapp-personal-mcp", version: "1.0.0" });
  for (const register of [getQr, pair, diagnostics, reset, status, sendMessage, sendFile, listChats, getMessages, checkNumber, logout]) {
    register(server);
  }
  return server;
}
