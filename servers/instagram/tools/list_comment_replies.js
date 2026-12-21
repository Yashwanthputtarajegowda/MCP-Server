import { z } from "zod";
import { GRAPH_BASE, getCredentials, extractUsername, waitForMediaContainer, ok } from "../lib.js";

export function register(server) {
  server.tool("list_comment_replies", "Fetch all replies (including your own replies) under a specific parent comment ID", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    comment_id: z.string(),
  }, async ({ account, comment_id }) => {
    const { token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${comment_id}/replies?fields=id,text,username,timestamp,like_count,hidden&access_token=${token}`);
    return ok(await res.json());
  });
}
