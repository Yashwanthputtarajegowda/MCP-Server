import { z } from "zod";
import { GRAPH_BASE, getCredentials, extractUsername, waitForMediaContainer, ok } from "../lib.js";

export function register(server) {
  server.tool("check_container_status", "Check upload/processing status of an Instagram media container ID", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    container_id: z.string(),
  }, async ({ account, container_id }) => {
    const { token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${container_id}?fields=id,status_code,status&access_token=${token}`);
    return ok(await res.json());
  });
}
