import { z } from "zod";
import { GRAPH_BASE, getCredentials, ok } from "../lib.js";

export function register(server) {

  server.tool(
    "get_online_followers",
    "How many followers were online, hour by hour",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs").describe("Which connected account"),
    },
    async ({ account }) => {
      const { igId, token } = getCredentials(account);
      if (!igId || !token) return ok({ error: `${account} is not configured` });
      const res = await fetch(`${GRAPH_BASE}/${igId}/insights?metric=online_followers&period=lifetime&access_token=${token}`);
      return ok({ account, data: await res.json() });
    }
  );
}
