import { z } from "zod";
import { GRAPH_BASE, getCredentials, extractUsername, waitForMediaContainer, ok } from "../lib.js";

export function register(server) {
  server.tool("search_hashtag", "Search an Instagram hashtag to get its Hashtag ID and top/recent posts", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    hashtag: z.string().describe("Hashtag without # e.g. mandya or karnataka"),
    feed_type: z.enum(["top_media", "recent_media"]).default("top_media"),
    limit: z.number().min(1).max(25).default(10),
  }, async ({ account, hashtag, feed_type, limit }) => {
    const { igId, token } = getCredentials(account);
    const cleanTag = hashtag.replace(/^#/, "").trim();
    const searchRes = await fetch(`${GRAPH_BASE}/ig_hashtag_search?user_id=${igId}&q=${encodeURIComponent(cleanTag)}&access_token=${token}`);
    const searchData = await searchRes.json();
    const tagId = searchData?.data?.[0]?.id;
    if (!tagId) return ok(searchData);

    const mediaRes = await fetch(`${GRAPH_BASE}/${tagId}/${feed_type}?user_id=${igId}&fields=id,caption,media_type,permalink,timestamp,like_count,comments_count&limit=${limit}&access_token=${token}`);
    return ok({ hashtag: cleanTag, hashtag_id: tagId, posts: await mediaRes.json() });
  });
}
