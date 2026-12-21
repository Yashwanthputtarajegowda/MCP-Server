import { z } from "zod";
import { GRAPH_BASE, getCredentials, extractUsername, waitForMediaContainer, ok } from "../lib.js";

export function register(server) {
  server.tool("delete_media", "Delete a published post or reel by Media ID", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    media_id: z.string(),
  }, async ({ account, media_id }) => {
    const { token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${media_id}?access_token=${token}`, { method: "DELETE" });
    return ok(await res.json());
  });
}
