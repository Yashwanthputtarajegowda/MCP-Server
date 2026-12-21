import { z } from "zod";
import { GRAPH_BASE, getCredentials, extractUsername, waitForMediaContainer, ok } from "../lib.js";

export function register(server) {
  server.tool("delete_comment", "Permanently delete a comment by Comment ID", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    comment_id: z.string(),
  }, async ({ account, comment_id }) => {
    const { token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${comment_id}?access_token=${token}`, { method: "DELETE" });
    return ok(await res.json());
  });
}
