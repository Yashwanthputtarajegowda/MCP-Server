import { z } from "zod";
import { GRAPH_BASE, getCredentials, ok } from "../lib.js";

export function register(server) {

  server.tool(
    "get_profile_activity",
    "Profile views, website clicks, email and text clicks for one account",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs").describe("Which connected account"),
      period: z.enum(["day", "week", "days_28"]).default("day").describe("Aggregation window"),
    },
    async ({ account, period }) => {
      const { igId, token } = getCredentials(account);
      if (!igId || !token) return ok({ error: `${account} is not configured` });
      const metrics = "profile_views,website_clicks,email_contacts,get_directions_clicks,text_message_clicks";
      const res = await fetch(`${GRAPH_BASE}/${igId}/insights?metric=${metrics}&period=${period}&metric_type=total_value&access_token=${token}`);
      return ok({ account, period, data: await res.json() });
    }
  );
}
