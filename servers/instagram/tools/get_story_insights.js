import { z } from "zod";
import { GRAPH_BASE, getCredentials, ok } from "../lib.js";

export function register(server) {

  server.tool(
    "get_story_insights",
    "Views, reach, replies, navigation actions and shares for one story",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs").describe("Which connected account"),
      story_id: z.string().describe("The story media id"),
    },
    async ({ account, story_id }) => {
      const { token } = getCredentials(account);
      if (!token) return ok({ error: `${account} is not configured` });
      const metrics = "views,reach,replies,navigation,shares";
      const res = await fetch(`${GRAPH_BASE}/${story_id}/insights?metric=${metrics}&access_token=${token}`);
      return ok({ account, story_id, data: await res.json() });
    }
  );
}
