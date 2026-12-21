import { z } from "zod";
import { GRAPH_BASE, getCredentials, ok } from "../lib.js";

export function register(server) {

  server.tool(
    "get_token_info",
    "Scopes and expiry of the access token in use",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs").describe("Which connected account"),
    },
    async ({ account }) => {
      const { token } = getCredentials(account);
      if (!token) return ok({ error: `${account} is not configured` });
      const url = `${GRAPH_BASE}/debug_token?input_token=${token}&access_token=${token}`;
      return ok({ account, data: await (await fetch(url)).json() });
    }
  );
}
