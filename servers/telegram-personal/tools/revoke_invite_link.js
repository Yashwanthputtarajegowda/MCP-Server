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
    "revoke_invite_link",
    "Revoke an invite link so it stops working",
    {
      chat: z.string().describe("Username (@name) or numeric id of the chat"),
      link: z.string().min(1).describe("The invite link to revoke"),
    },
    safe(async ({ chat, link }) => {
      const client = await getClient();
      const peer = await client.getInputEntity(chat);
      const result = await client.invoke(
        new Api.messages.EditExportedChatInvite({ peer, link, revoked: true })
      );
      return { ok: true, chat, link, revoked: true, invite: result.invite ? linkInfo(result.invite) : null };
    })
  );
}
