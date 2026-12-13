import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

export function createTelegramServer() {
  const server = new McpServer({
    name: "telegram-mcp",
    version: "1.0.0",
  });

  server.tool(
    "send_message",
    "Send a text message to a Telegram chat ID or @channel_username",
    {
      chat_id: z.string().describe("Target Chat ID or @channel_username"),
      text: z.string().describe("Message text"),
    },
    async ({ chat_id, text }) => {
      const token = process.env.TELEGRAM_BOT_TOKEN;
      if (!token) {
        return { content: [{ type: "text", text: "Missing TELEGRAM_BOT_TOKEN in environment variables." }] };
      }

      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id, text }),
      });
      const data = await res.json();
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    }
  );

  server.tool(
    "check_messages",
    "Fetch recent incoming messages to the Telegram bot",
    {
      limit: z.number().min(1).max(50).default(10),
    },
    async ({ limit }) => {
      const token = process.env.TELEGRAM_BOT_TOKEN;
      if (!token) {
        return { content: [{ type: "text", text: "Missing TELEGRAM_BOT_TOKEN in environment variables." }] };
      }

      const res = await fetch(`https://api.telegram.org/bot${token}/getUpdates?limit=${limit}`);
      const data = await res.json();
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    }
  );

  return server;
}
