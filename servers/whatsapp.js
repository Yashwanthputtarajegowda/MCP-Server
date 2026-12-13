import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

export function createWhatsappServer() {
  const server = new McpServer({
    name: "whatsapp-mcp",
    version: "1.0.0",
  });

  server.tool(
    "send_text_message",
    "Send a WhatsApp text message via Meta WhatsApp Cloud API",
    {
      to: z.string().describe("Recipient phone number with country code (e.g. 919876543210)"),
      text: z.string().describe("Message body text"),
    },
    async ({ to, text }) => {
      const token = process.env.WHATSAPP_TOKEN;
      const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
      if (!token || !phoneId) {
        return { content: [{ type: "text", text: "Missing WHATSAPP_TOKEN or WHATSAPP_PHONE_NUMBER_ID in environment variables." }] };
      }

      const res = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to,
          type: "text",
          text: { body: text },
        }),
      });
      const data = await res.json();
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    }
  );

  return server;
}
