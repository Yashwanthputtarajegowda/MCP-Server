import { z } from "zod";
import { GRAPH_BASE, getCredentials, extractUsername, waitForMediaContainer, ok } from "../lib.js";

export function register(server) {
  server.tool("get_publishing_limit", "Check 24-hour API publishing quota usage and remaining posts", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
  }, async ({ account }) => {
    const { igId, token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${igId}/content_publishing_limit?fields=config,quota_usage&access_token=${token}`);
    return ok(await res.json());
  });
}
