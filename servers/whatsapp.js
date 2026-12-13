import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

const WA_BASE = "https://graph.facebook.com/v21.0";
let cachedWabaId = null;

function getWaEnv() {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const wabaId = process.env.WHATSAPP_WABA_ID || cachedWabaId;
  if (!token || !phoneId) throw new Error("Missing WHATSAPP_TOKEN or WHATSAPP_PHONE_NUMBER_ID.");
  return { token, phoneId, wabaId };
}

async function resolveWabaId() {
  const { token, phoneId, wabaId } = getWaEnv();
  if (wabaId) return wabaId;

  // 1. Try token debug granular scopes first
  try {
    const debugRes = await fetch(`${WA_BASE}/debug_token?input_token=${token}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const debugData = await debugRes.json();
    const scopes = debugData?.data?.granular_scopes || [];
    for (const s of scopes) {
      if (
        (s.scope === "whatsapp_business_management" || s.scope === "whatsapp_business_messaging") &&
        Array.isArray(s.target_ids) &&
        s.target_ids.length > 0
      ) {
        cachedWabaId = s.target_ids[0];
        return cachedWabaId;
      }
    }
  } catch (_) {}

  // 2. Fallback: scan user businesses & WABAs matching phoneNumberId
  try {
    const bizRes = await fetch(
      `${WA_BASE}/me/businesses?fields=id,owned_whatsapp_business_accounts{id,phone_numbers{id}},client_whatsapp_business_accounts{id,phone_numbers{id}}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const bizData = await bizRes.json();
    for (const biz of bizData?.data || []) {
      const wabas = [
        ...(biz.owned_whatsapp_business_accounts?.data || []),
        ...(biz.client_whatsapp_business_accounts?.data || []),
      ];
      for (const w of wabas) {
        const phones = w.phone_numbers?.data || [];
        if (phones.some((p) => p.id === phoneId)) {
          cachedWabaId = w.id;
          return cachedWabaId;
        }
      }
      if (wabas.length > 0 && !cachedWabaId) {
        cachedWabaId = wabas[0].id;
      }
    }
  } catch (_) {}

  if (!cachedWabaId) {
    throw new Error("Could not auto-detect WABA ID. Set WHATSAPP_WABA_ID in environment variables.");
  }
  return cachedWabaId;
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
  const server = new McpServer({ name: "whatsapp-mcp", version: "3.1.0" });

  // --- Account & Business Profile Management ---
  server.tool("get_whatsapp_account_status", "Verify WhatsApp Business phone number status, display name, WABA ID, and quality rating", {}, async () => {
    const { token, phoneId } = getWaEnv();
    const res = await fetch(`${WA_BASE}/${phoneId}?fields=id,display_phone_number,verified_name,quality_rating,status&access_token=${token}`);
    const phoneInfo = await res.json();
    let wabaId = null;
    try { wabaId = await resolveWabaId(); } catch (_) {}
    return ok({ status: "connected", waba_id: wabaId || "auto-pending", ...phoneInfo });
  });

  server.tool("get_business_profile", "Fetch WhatsApp Business profile details (about, address, description, email, websites)", {}, async () => {
    const { token, phoneId } = getWaEnv();
    const res = await fetch(`${WA_BASE}/${phoneId}/whatsapp_business_profile?fields=about,address,description,email,profile_picture_url,websites,vertical&access_token=${token}`);
    return ok(await res.json());
  });

  server.tool("update_business_profile", "Update WhatsApp Business profile about text, description, address, email, or websites", {
    about: z.string().max(139).optional().describe("Short status/About text shown under phone number"),
    description: z.string().max(512).optional().describe("Business description"),
    address: z.string().max(256).optional(),
    email: z.string().email().optional(),
    websites: z.array(z.string().url()).max(2).optional(),
    vertical: z.enum(["UNDEFINED", "OTHER", "AUTO", "BEAUTY", "APPAREL", "EDU", "ENTERTAIN", "EVENT_PLAN", "FINANCE", "GROCERY", "GOVT", "HOTEL", "HEALTH", "NONPROFIT", "PROF_SERVICES", "RETAIL", "TRAVEL", "RESTAURANT", "NOT_A_BIZ"]).optional(),
  }, async (args) => {
    const { token, phoneId } = getWaEnv();
    const res = await fetch(`${WA_BASE}/${phoneId}/whatsapp_business_profile`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", ...args }),
    });
    return ok(await res.json());
  });

  // --- Messaging (Text, Quote Reply, Reaction, Media, Location) ---
  server.tool("send_text_message", "Send a WhatsApp text message (supports optional reply_to_message_id)", {
    to: z.string(),
    text: z.string(),
    preview_url: z.boolean().default(false),
    reply_to_message_id: z.string().optional().describe("Optional wamid... to quote-reply to a specific message"),
  }, async ({ to, text, preview_url, reply_to_message_id }) => ok(await waSend({
    to,
    type: "text",
    ...(reply_to_message_id ? { context: { message_id: reply_to_message_id } } : {}),
    text: { body: text, preview_url },
  })));

  server.tool("reply_to_message", "Quote-reply directly to an incoming WhatsApp message ID (wamid...)", {
    to: z.string(),
    message_id: z.string().describe("Incoming WhatsApp Message ID (wamid...)"),
    text: z.string(),
  }, async ({ to, message_id, text }) => ok(await waSend({
    to,
    type: "text",
    context: { message_id },
    text: { body: text },
  })));

  server.tool("send_reaction", "React with an emoji (e.g. 👍, ❤️, 🙏, 🔥) to a specific WhatsApp message", {
    to: z.string(),
    message_id: z.string().describe("Target WhatsApp Message ID (wamid...)"),
    emoji: z.string().default("👍").describe("Emoji character (pass empty string to remove reaction)"),
  }, async ({ to, message_id, emoji }) => ok(await waSend({
    to,
    type: "reaction",
    reaction: { message_id, emoji },
  })));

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

  server.tool("send_audio_message", "Send an audio file (MP3/OGG/AAC) on WhatsApp via public HTTPS URL", {
    to: z.string(),
    audio_url: z.string().url(),
  }, async ({ to, audio_url }) => ok(await waSend({ to, type: "audio", audio: { link: audio_url } })));

  server.tool("send_sticker_message", "Send a WebP sticker on WhatsApp via public HTTPS URL", {
    to: z.string(),
    sticker_url: z.string().url(),
  }, async ({ to, sticker_url }) => ok(await waSend({ to, type: "sticker", sticker: { link: sticker_url } })));

  server.tool("send_location_message", "Send a geographic location pin on WhatsApp", {
    to: z.string(),
    latitude: z.number(),
    longitude: z.number(),
    name: z.string().optional(),
    address: z.string().optional(),
  }, async ({ to, latitude, longitude, name, address }) => ok(await waSend({ to, type: "location", location: { latitude, longitude, name, address } })));

  server.tool("get_media_url", "Resolve an incoming WhatsApp media_id to its temporary download URL and MIME type", {
    media_id: z.string(),
  }, async ({ media_id }) => {
    const { token } = getWaEnv();
    const res = await fetch(`${WA_BASE}/${media_id}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    return ok(await res.json());
  });

  // --- Interactive Messages (Buttons, List Menus & CTA URL Buttons) ---
  server.tool("send_interactive_buttons", "Send a WhatsApp message with up to 3 quick-reply buttons", {
    to: z.string(),
    body_text: z.string(),
    buttons: z.array(z.string().max(20)).min(1).max(3),
    footer_text: z.string().optional(),
  }, async ({ to, body_text, buttons, footer_text }) => ok(await waSend({
    to,
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: body_text },
      ...(footer_text ? { footer: { text: footer_text } } : {}),
      action: {
        buttons: buttons.map((title, idx) => ({ type: "reply", reply: { id: `btn_${idx + 1}`, title } })),
      },
    },
  })));

  server.tool("send_interactive_list", "Send an interactive dropdown list menu with up to 10 selectable options", {
    to: z.string(),
    header_text: z.string().optional(),
    body_text: z.string(),
    footer_text: z.string().optional(),
    button_label: z.string().max(20).default("Select Option"),
    section_title: z.string().max(24).default("Options"),
    rows: z.array(z.object({
      id: z.string().max(200),
      title: z.string().max(24),
      description: z.string().max(72).optional(),
    })).min(1).max(10),
  }, async ({ to, header_text, body_text, footer_text, button_label, section_title, rows }) => ok(await waSend({
    to,
    type: "interactive",
    interactive: {
      type: "list",
      ...(header_text ? { header: { type: "text", text: header_text } } : {}),
      body: { text: body_text },
      ...(footer_text ? { footer: { text: footer_text } } : {}),
      action: {
        button: button_label,
        sections: [{ title: section_title, rows }],
      },
    },
  })));

  server.tool("send_cta_url_button", "Send a WhatsApp message with a clickable website URL button", {
    to: z.string(),
    body_text: z.string(),
    display_text: z.string().max(20).describe("Button label e.g. Open Link"),
    url: z.string().url().describe("Target HTTPS URL"),
    footer_text: z.string().optional(),
  }, async ({ to, body_text, display_text, url, footer_text }) => ok(await waSend({
    to,
    type: "interactive",
    interactive: {
      type: "cta_url",
      body: { text: body_text },
      ...(footer_text ? { footer: { text: footer_text } } : {}),
      action: {
        name: "cta_url",
        parameters: { display_text, url },
      },
    },
  })));

  server.tool("mark_message_as_read", "Mark an incoming WhatsApp message as read (blue ticks)", {
    message_id: z.string(),
  }, async ({ message_id }) => ok(await waSend({ status: "read", message_id })));

  // --- Templates Management ---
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

  server.tool("list_message_templates", "Auto-detect WABA ID and list WhatsApp Business message templates and approval status", {
    limit: z.number().default(20),
  }, async ({ limit }) => {
    const { token } = getWaEnv();
    const wabaId = await resolveWabaId();
    const res = await fetch(`${WA_BASE}/${wabaId}/message_templates?limit=${limit}&access_token=${token}`);
    return ok(await res.json());
  });

  server.tool("create_message_template", "Create and submit a new WhatsApp Business message template for Meta approval", {
    name: z.string().describe("Lowercase snake_case template name e.g. order_update_kn"),
    category: z.enum(["UTILITY", "MARKETING", "AUTHENTICATION"]).default("UTILITY"),
    language: z.string().default("en_US"),
    body_text: z.string().describe("Template body text (use {{1}}, {{2}} for variables)"),
    footer_text: z.string().optional(),
  }, async ({ name, category, language, body_text, footer_text }) => {
    const { token } = getWaEnv();
    const wabaId = await resolveWabaId();
    const components = [{ type: "BODY", text: body_text }];
    if (footer_text) components.push({ type: "FOOTER", text: footer_text });

    const res = await fetch(`${WA_BASE}/${wabaId}/message_templates`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ name, category, language, components }),
    });
    return ok(await res.json());
  });

  server.tool("delete_message_template", "Delete a WhatsApp Business message template by name", {
    name: z.string(),
  }, async ({ name }) => {
    const { token } = getWaEnv();
    const wabaId = await resolveWabaId();
    const res = await fetch(`${WA_BASE}/${wabaId}/message_templates?name=${encodeURIComponent(name)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    return ok(await res.json());
  });

  return server;
}
