import { z } from "zod";
import { GRAPH_BASE, getCredentials, extractUsername, waitForMediaContainer, ok } from "../lib.js";

export function register(server) {
  server.tool("hide_comment", "Hide or unhide a comment on a post", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    comment_id: z.string(),
    hide: z.boolean(),
  }, async ({ account, comment_id, hide }) => {
    const { token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${comment_id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hide, access_token: token }),
    });
    return ok(await res.json());
  });
}
