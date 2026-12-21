import { z } from "zod";
import { GRAPH_BASE, getCredentials, extractUsername, waitForMediaContainer, ok } from "../lib.js";

export function register(server) {
  server.tool("post_comment", "Post a new top-level comment on a post or reel", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    media_id: z.string(),
    message: z.string(),
  }, async ({ account, media_id, message }) => {
    const { token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${media_id}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, access_token: token }),
    });
    return ok(await res.json());
  });
}
