import { z } from "zod";
import { GRAPH_BASE, getCredentials, extractUsername, waitForMediaContainer, ok } from "../lib.js";

export function register(server) {
  server.tool("send_private_reply_to_comment", "Send a direct DM to a user who commented on your post/reel (Comment-to-DM automation)", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    comment_id: z.string().describe("Comment ID from list_media_comments"),
    message: z.string().describe("Direct message text to send privately to the commenter"),
  }, async ({ account, comment_id, message }) => {
    const { igId, token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${igId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        recipient: { comment_id },
        message: { text: message },
        access_token: token,
      }),
    });
    return ok(await res.json());
  });
}
