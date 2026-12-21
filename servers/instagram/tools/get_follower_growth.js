import { z } from "zod";
import { GRAPH_BASE, getCredentials, ok } from "../lib.js";

export function register(server) {

  server.tool(
    "get_follower_growth",
    "Follower count day by day between two dates",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs").describe("Which connected account"),
      since: z.string().describe("Start date, YYYY-MM-DD"),
      until: z.string().describe("End date, YYYY-MM-DD"),
    },
    async ({ account, since, until }) => {
      const { igId, token } = getCredentials(account);
      if (!igId || !token) return ok({ error: `${account} is not configured` });
      const res = await fetch(`${GRAPH_BASE}/${igId}/insights?metric=follower_count&period=day&since=${since}&until=${until}&access_token=${token}`);
      return ok({ account, since, until, data: await res.json() });
    }
  );
}
