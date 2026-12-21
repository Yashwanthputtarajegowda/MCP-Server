import { z } from "zod";
import { GRAPH_BASE, getCredentials, ok } from "../lib.js";

export function register(server) {

  server.tool(
    "get_story_insights",
    "Reach, impressions, exits, taps and replies for one story",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs").describe("Which connected account"),
      story_id: z.string().describe("The story media id"),
    },
    async ({ account, story_id }) => {
      const { token } = getCredentials(account);
      if (!token) return ok({ error: `${account} is not configured` });
      const metrics = "impressions,reach,replies,exits,taps_forward,taps_back";
      const res = await fetch(`${GRAPH_BASE}/${story_id}/insights?metric=${metrics}&access_token=${token}`);
      return ok({ account, story_id, data: await res.json() });
    }
  );
}
