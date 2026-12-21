import { z } from "zod";
import { GRAPH_BASE, getCredentials, extractUsername, waitForMediaContainer, ok } from "../lib.js";

export function register(server) {
  server.tool("get_media_insights", "Get detailed analytics for a post or reel: reach, views, saved, shares, likes, comments. Pass the metric names you want", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    media_id: z.string(),
    metrics: z.string().default("reach,saved,shares,likes,comments,total_interactions"),
  }, async ({ account, media_id, metrics }) => {
    const { token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${media_id}/insights?metric=${encodeURIComponent(metrics)}&access_token=${token}`);
    return ok(await res.json());
  });
}
