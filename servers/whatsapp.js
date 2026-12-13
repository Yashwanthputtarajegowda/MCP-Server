import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

const WA_BASE = "https://graph.facebook.com/v21.0";

function getWaEnv() {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const wabaId = process.env.WHATSAPP_WABA_ID;
  if (!token || !phoneId) throw new Error("Missing WHATSAPP_TOKEN or WHATSAPP_PHONE_NUMBER_ID.");
  return { token, phoneId, wabaId };
}

async function waSend(body) {
  const { token, phoneId } = getWaEnv();
  const res = await fetch(`${WA_BASE}/${phoneId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", ...body }),
  });
  return res.json();
}

const ok = (data) => ({ content: [{ type: "text", text: JSON.stringify(data, null, 2) }] });

export function createWhatsappServer() {
  const server = new McpServer({ name: "whatsapp-mcp", version: "2.0.0" });

  server.tool("get_whatsapp_account_status", "Verify WhatsApp Business phone number status and display name", {}, async () => {
    const { token, phoneId } = getWaEnv();
    const res = await fetch(`${WA_BASE}/${phoneId}?fields=id,display_phone_number,verified_name,quality_rating,status&access_token=${token}`);
    return ok(await res.json());
  });

  server.tool("send_text_message", "Send a WhatsApp text message", {
    to: z.string(),
    text: z.string(),
    preview_url: z.boolean().default(false),
  }, async ({ to, text, preview_url }) => ok(await waSend({ to, type: "text", text: { body: text, preview_url } })));

  server.tool("send_template_message", "Send an approved WhatsApp Business template message", {
    to: z.string(),
    template_name: z.string(),
    language_code: z.string().default("en_US"),
    body_params: z.array(z.string()).optional(),
  }, async ({ to, template_name, language_code, body_params }) => {
    const template = { name: template_name, language: { code: language_code } };
    if (body_params?.length) {
      template.components = [{ type: "body", parameters: body_params.map((text) => ({ type: "text", text })) }];
    }
    return ok(await waSend({ to, type: "template", template }));
  });

  server.tool("send_image_message", "Send an image on WhatsApp using a public HTTPS URL", {
    to: z.string(),
    image_url: z.string().url(),
    caption: z.string().optional(),
  }, async ({ to, image_url, caption }) => ok(await waSend({ to, type: "image", image: { link: image_url, caption } })));

  server.tool("send_document_message", "Send a PDF or document file on WhatsApp", {
    to: z.string(),
    document_url: z.string().url(),
    filename: z.string().optional(),
    caption: z.string().optional(),
  }, async ({ to, document_url, filename, caption }) => ok(await waSend({ to, type: "document", document: { link: document_url, filename, caption } })));

  server.tool("send_video_message", "Send an MP4 video on WhatsApp", {
    to: z.string(),
    video_url: z.string().url(),
    caption: z.string().optional(),
  }, async ({ to, video_url, caption }) => ok(await waSend({ to, type: "video", video: { link: video_url, caption } })));

  server.tool("send_location_message", "Send a geographic location pin on WhatsApp", {
    to: z.string(),
    latitude: z.number(),
    longitude: z.number(),
    name: z.string().optional(),
    address: z.string().optional(),
  }, async ({ to, latitude, longitude, name, address }) => ok(await waSend({ to, type: "location", location: { latitude, longitude, name, address } })));

  server.tool("send_interactive_buttons", "Send a WhatsApp message with up to 3 quick-reply buttons", {
    to: z.string(),
    body_text: z.string(),
    buttons: z.array(z.string().max(20)).min(1).max(3),
  }, async ({ to, body_text, buttons }) => ok(await waSend({
    to,
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: body_text },
      action: {
        buttons: buttons.map((title, idx) => ({ type: "reply", reply: { id: `btn_${idx + 1}`, title } })),
      },
    },
  })));

  server.tool("mark_message_as_read", "Mark an incoming WhatsApp message as read (blue ticks)", {
    message_id: z.string(),
  }, async ({ message_id }) => ok(await waSend({ status: "read", message_id })));

  server.tool("list_message_templates", "List WhatsApp Business message templates", {
    limit: z.number().default(20),
  }, async ({ limit }) => {
    const { token, wabaId } = getWaEnv();
    if (!wabaId) return ok({ error: "Set WHATSAPP_WABA_ID in environment variables." });
    const res = await fetch(`${WA_BASE}/${wabaId}/message_templates?limit=${limit}&access_token=${token}`);
    return ok(await res.json());
  });

  return server;
}
