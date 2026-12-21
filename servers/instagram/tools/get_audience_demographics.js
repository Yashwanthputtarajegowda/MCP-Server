import { z } from "zod";
import { GRAPH_BASE, getCredentials, ok } from "../lib.js";

export function register(server) {

  server.tool(
    "get_audience_demographics",
    "Follower breakdown by age, gender, city or country",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs").describe("Which connected account"),
      breakdown: z.enum(["age", "gender", "city", "country"]).default("age").describe("How to split the audience"),
    },
    async ({ account, breakdown }) => {
      const { igId, token } = getCredentials(account);
      if (!igId || !token) return ok({ error: `${account} is not configured` });
      const url = `${GRAPH_BASE}/${igId}/insights?metric=follower_demographics&period=lifetime&metric_type=total_value&breakdown=${breakdown}&access_token=${token}`;
      return ok({ account, breakdown, data: await (await fetch(url)).json() });
    }
  );
}
