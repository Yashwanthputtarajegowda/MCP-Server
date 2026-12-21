import { z } from "zod";
import { GRAPH_BASE, getCredentials, ok } from "../lib.js";

export function register(server) {

  server.tool(
    "get_insights_by_period",
    "Account insights for a chosen date range and metrics",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs").describe("Which connected account"),
      metrics: z.string().default("reach,impressions,profile_views").describe("Comma separated metric names"),
      since: z.string().describe("Start date, YYYY-MM-DD"),
      until: z.string().describe("End date, YYYY-MM-DD"),
      period: z.enum(["day", "week", "days_28"]).default("day").describe("Aggregation window"),
    },
    async ({ account, metrics, since, until, period }) => {
      const { igId, token } = getCredentials(account);
      if (!igId || !token) return ok({ error: `${account} is not configured` });
      const url = `${GRAPH_BASE}/${igId}/insights?metric=${metrics}&period=${period}&since=${since}&until=${until}&access_token=${token}`;
      return ok({ account, metrics, since, until, data: await (await fetch(url)).json() });
    }
  );
}
