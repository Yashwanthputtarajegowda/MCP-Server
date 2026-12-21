import { z } from "zod";
import { GRAPH_BASE, getCredentials, extractUsername, waitForMediaContainer, ok } from "../lib.js";

export function register(server) {
  server.tool("list_tagged_media", "List posts and reels where your Instagram account was tagged", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    limit: z.number().default(15),
  }, async ({ account, limit }) => {
    const { igId, token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${igId}/tags?fields=id,caption,media_type,permalink,timestamp,username,like_count,comments_count&limit=${limit}&access_token=${token}`);
    return ok(await res.json());
  });
}
