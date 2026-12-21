import { z } from "zod";
import { GRAPH_BASE, getCredentials, ok, waitForMediaContainer } from "../lib.js";

export function register(server) {

  server.tool(
    "get_linked_page",
    "The Facebook page linked to this Instagram account",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs").describe("Which connected account"),
    },
    async ({ account }) => {
      const { igId, token } = getCredentials(account);
      if (!igId || !token) return ok({ error: `${account} is not configured` });
      const url = `${GRAPH_BASE}/${igId}?fields=name,username,followers_count,media_count&access_token=${token}`;
      return ok({ account, data: await (await fetch(url)).json() });
    }
  );
}
