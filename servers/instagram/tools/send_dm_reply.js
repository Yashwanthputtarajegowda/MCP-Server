import { z } from "zod";
import { GRAPH_BASE, getCredentials, extractUsername, waitForMediaContainer, ok } from "../lib.js";

export function register(server) {
  server.tool("send_dm_reply", "Send a Direct Message reply to an Instagram user IGSID", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    recipient_id: z.string(),
    message: z.string(),
  }, async ({ account, recipient_id, message }) => {
    const { igId, token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${igId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ recipient: { id: recipient_id }, message: { text: message }, access_token: token }),
    });
    return ok(await res.json());
  });
}
