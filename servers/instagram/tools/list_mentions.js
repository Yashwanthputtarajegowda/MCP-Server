import { z } from "zod";
import { GRAPH_BASE, getCredentials, ok, waitForMediaContainer } from "../lib.js";

export function register(server) {

  server.tool(
    "list_mentions",
    "Media where your account is mentioned",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs").describe("Which connected account"),
      limit: z.number().int().min(1).max(50).default(20).describe("How many items"),
    },
    async ({ account, limit }) => {
      const { igId, token } = getCredentials(account);
      if (!igId || !token) return ok({ error: `${account} is not configured` });
      const fields = "id,caption,media_type,media_url,permalink,timestamp,username";
      const url = `${GRAPH_BASE}/${igId}/mentioned_media?fields=${fields}&limit=${limit}&access_token=${token}`;
      return ok({ account, data: await (await fetch(url)).json() });
    }
  );
}
