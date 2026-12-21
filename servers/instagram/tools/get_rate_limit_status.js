import { z } from "zod";
import { GRAPH_BASE, getCredentials, ok, waitForMediaContainer } from "../lib.js";

export function register(server) {

  server.tool(
    "get_rate_limit_status",
    "X-Business-Use-Case-Usage for the token: how close the app is to the hourly limits",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs").describe("Which connected account"),
    },
    async ({ account }) => {
      const { igId, token } = getCredentials(account);
      if (!igId || !token) return ok({ error: `${account} is not configured` });
      const res = await fetch(`${GRAPH_BASE}/${igId}?fields=id,username&access_token=${token}`);
      await res.json();
      return ok({
        account,
        status: res.status,
        usage_header: res.headers.get("x-business-use-case-usage") || null,
        app_usage_header: res.headers.get("x-app-usage") || null,
      });
    }
  );
}
