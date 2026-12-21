import { z } from "zod";
import { GRAPH_BASE, getCredentials, ok, waitForMediaContainer } from "../lib.js";

export function register(server) {

  server.tool(
    "get_publishing_eligibility",
    "Whether this account may publish right now, and how many posts remain in the 24-hour window",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs").describe("Which connected account"),
    },
    async ({ account }) => {
      const { igId, token } = getCredentials(account);
      if (!igId || !token) return ok({ error: `${account} is not configured` });
      const url = `${GRAPH_BASE}/${igId}/content_publishing_limit?fields=quota_usage,config&access_token=${token}`;
      return ok({ account, data: await (await fetch(url)).json() });
    }
  );
}
