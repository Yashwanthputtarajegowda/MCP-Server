import { z } from "zod";
import { GRAPH_BASE, getCredentials, ok } from "../lib.js";

export function register(server) {

  server.tool(
    "refresh_long_lived_token",
    "Refresh a long-lived Instagram token so it lasts another 60 days. Returns the new token, which must be saved in Render",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs").describe("Which connected account"),
    },
    async ({ account }) => {
      const { token } = getCredentials(account);
      if (!token) return ok({ error: `${account} is not configured` });
      const url = `https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${token}`;
      const data = await (await fetch(url)).json();
      return ok({
        account,
        data,
        next: "Save access_token into Render as the account token, then redeploy.",
      });
    }
  );
}
