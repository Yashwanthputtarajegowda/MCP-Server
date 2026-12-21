import { z } from "zod";
import { GRAPH_BASE, getCredentials, extractUsername, waitForMediaContainer, ok } from "../lib.js";

export function register(server) {
  server.tool("lookup_instagram_user", "Look up any public Instagram Creator/Business profile by @username or profile URL", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    target_username_or_url: z.string().describe("Instagram @username or profile URL e.g. @gowdruvlogs"),
    media_limit: z.number().min(1).max(25).default(6),
  }, async ({ account, target_username_or_url, media_limit }) => {
    const { igId, token } = getCredentials(account);
    const target = extractUsername(target_username_or_url);
    const fields = `business_discovery.username(${target}){id,username,name,biography,website,followers_count,follows_count,media_count,profile_picture_url,media.limit(${media_limit}){id,caption,media_type,permalink,timestamp,like_count,comments_count}}`;
    const res = await fetch(`${GRAPH_BASE}/${igId}?fields=${encodeURIComponent(fields)}&access_token=${token}`);
    return ok(await res.json());
  });
}
