import { z } from "zod";
import { GRAPH_BASE, getCredentials, extractUsername, waitForMediaContainer, ok } from "../lib.js";

export function register(server) {
  server.tool("toggle_media_comments", "Enable or disable comments on a specific post or reel", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    media_id: z.string(),
    enabled: z.boolean().describe("true to allow comments, false to turn off comments"),
  }, async ({ account, media_id, enabled }) => {
    const { token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${media_id}?comment_enabled=${enabled}&access_token=${token}`, {
      method: "POST",
    });
    return ok(await res.json());
  });
}
