import { z } from "zod";
import { Api, safe, getClient } from "../lib.js";

function linkInfo(l) {
  return {
    link: l.link,
    title: l.title || null,
    expires: l.expireDate ? new Date(l.expireDate * 1000).toISOString() : null,
    usage_limit: l.usageLimit || null,
    used: l.usage || 0,
    revoked: Boolean(l.revoked),
  };
}

export function register(server) {

  server.tool(
    "create_invite_link",
    "Create an invite link for a group or channel, with an optional expiry, use limit and approval requirement",
    {
      chat: z.string().describe("Username (@name) or numeric id of the chat"),
      title: z.string().optional().describe("Label to tell links apart"),
      expire_seconds: z.number().int().min(0).default(0).describe("0 means never expires, otherwise seconds from now"),
      usage_limit: z.number().int().min(0).default(0).describe("0 means unlimited uses"),
      request_needed: z.boolean().default(false).describe("Require admin approval before joining"),
    },
    safe(async ({ chat, title, expire_seconds, usage_limit, request_needed }) => {
      const client = await getClient();
      const peer = await client.getInputEntity(chat);
      const expire = expire_seconds > 0 ? Math.floor(Date.now() / 1000) + expire_seconds : 0;
      const invite = await client.invoke(
        new Api.messages.ExportChatInvite({
          peer,
          expire_date: expire,
          usage_limit,
          title: title || "",
          request_needed,
        })
      );
      return { ok: true, chat, invite: linkInfo(invite) };
    })
  );
}
