import { z } from "zod";
import { GRAPH_BASE, getCredentials, ok } from "../lib.js";

export function register(server) {
  server.tool(
    "get_account_summary",
    "Name, username, follower count and media count for one account",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs").describe("Which connected account"),
    },
    async ({ account }) => {
      const { igId, token } = getCredentials(account);
      if (!igId || !token) return ok({ account, error: `${account} is not configured` });
      const url = `${GRAPH_BASE}/${igId}?fields=id,name,username,followers_count,follows_count,media_count&access_token=${token}`;
      return ok({ account, data: await (await fetch(url)).json() });
    }
  );
}
