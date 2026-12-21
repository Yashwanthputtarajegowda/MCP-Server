import { z } from "zod";
import { GRAPH_BASE, getCredentials, extractUsername, waitForMediaContainer, ok } from "../lib.js";

export function register(server) {
  server.tool("list_media_comments", "Fetch top-level comments AND inline replies on a specific post or reel", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    media_id: z.string(),
    limit: z.number().default(25),
  }, async ({ account, media_id, limit }) => {
    const { token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${media_id}/comments?fields=id,text,username,timestamp,like_count,hidden,replies{id,text,username,timestamp,like_count}&limit=${limit}&access_token=${token}`);
    return ok(await res.json());
  });
}
