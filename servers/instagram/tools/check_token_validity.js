import { z } from "zod";
import { GRAPH_BASE, getCredentials, ok } from "../lib.js";

export function register(server) {
  server.tool(
    "check_token_validity",
    "Confirm the stored token still works and which environment variable feeds it. Expiry itself needs an app access token, which this server does not hold",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs").describe("Which connected account"),
    },
    async ({ account }) => {
      const { igId, token } = getCredentials(account);
      if (!igId || !token) return ok({ account, configured: false });
      const res = await fetch(`${GRAPH_BASE}/${igId}?fields=id,username&access_token=${token}`);
      const data = await res.json();
      return ok({
        account,
        configured: true,
        valid: Boolean(data.id),
        status: res.status,
        account_name: data.username || null,
        error: data.error ? data.error.message : null,
      });
    }
  );
}
