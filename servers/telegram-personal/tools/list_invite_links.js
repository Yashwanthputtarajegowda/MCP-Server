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
    "list_invite_links",
    "List the invite links of a group or channel, with how many times each was used",
    {
      chat: z.string().describe("Username (@name) or numeric id of the chat"),
      limit: z.number().int().min(1).max(100).default(20).describe("How many links"),
    },
    safe(async ({ chat, limit }) => {
      const client = await getClient();
      const peer = await client.getInputEntity(chat);
      const result = await client.invoke(
        new Api.messages.GetExportedChatInvites({
          peer,
          admin_id: new Api.InputUserSelf(),
          limit,
        })
      );
      return { ok: true, count: result.invites.length, links: result.invites.map(linkInfo) };
    })
  );
}
