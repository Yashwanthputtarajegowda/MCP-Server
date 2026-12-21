import { z } from "zod";
import { GRAPH_BASE, getCredentials, ok, waitForMediaContainer } from "../lib.js";

export function register(server) {

  server.tool(
    "get_business_discovery",
    "Public media and follower count of another public Instagram account",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs").describe("Which connected account"),
      username: z.string().min(1).describe("The other account's username, without @"),
      limit: z.number().int().min(1).max(50).default(12).describe("How many recent items"),
    },
    async ({ account, username, limit }) => {
      const { igId, token } = getCredentials(account);
      if (!igId || !token) return ok({ error: `${account} is not configured` });
      const inner = `followers_count,media_count,media.limit(${limit}){id,caption,media_type,permalink,like_count,comments_count,timestamp}`;
      const url = `${GRAPH_BASE}/${igId}?fields=business_discovery.username(${encodeURIComponent(username)}){${inner}}&access_token=${token}`;
      return ok({ account, username, data: await (await fetch(url)).json() });
    }
  );
}
