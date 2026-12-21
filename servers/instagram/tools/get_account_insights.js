import { z } from "zod";
import { GRAPH_BASE, getCredentials, extractUsername, waitForMediaContainer, ok } from "../lib.js";

export function register(server) {
  server.tool("get_account_insights", "Get account-level analytics (reach, views, accounts engaged)", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    period: z.enum(["day", "week", "days_28"]).default("day"),
  }, async ({ account, period }) => {
    const { igId, token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${igId}/insights?metric=reach,profile_views,accounts_engaged&period=${period}&metric_type=total_value&access_token=${token}`);
    return ok(await res.json());
  });
}
