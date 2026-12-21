import { z } from "zod";
import { GRAPH_BASE, getCredentials, ok, waitForMediaContainer } from "../lib.js";

export function register(server) {

  server.tool(
    "get_hashtag_recent_media",
    "Most recent public media for a hashtag",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs").describe("Which connected account"),
      hashtag: z.string().min(1).describe("Hashtag without the # sign"),
      limit: z.number().int().min(1).max(50).default(20).describe("How many items"),
    },
    async ({ account, hashtag, limit }) => {
      const { igId, token } = getCredentials(account);
      if (!igId || !token) return ok({ error: `${account} is not configured` });
      const search = await (await fetch(`${GRAPH_BASE}/ig_hashtag_search?user_id=${igId}&q=${encodeURIComponent(hashtag)}&access_token=${token}`)).json();
      const id = search.data?.[0]?.id;
      if (!id) return ok({ account, hashtag, error: "Hashtag not found", search });
      const fields = "id,caption,media_type,permalink,timestamp,like_count,comments_count";
      const recent = await (await fetch(`${GRAPH_BASE}/${id}/recent_media?user_id=${igId}&fields=${fields}&limit=${limit}&access_token=${token}`)).json();
      return ok({ account, hashtag, hashtag_id: id, data: recent });
    }
  );
}
