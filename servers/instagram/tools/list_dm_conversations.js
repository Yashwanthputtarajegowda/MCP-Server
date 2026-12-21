import { z } from "zod";
import { GRAPH_BASE, getCredentials, extractUsername, waitForMediaContainer, ok } from "../lib.js";

export function register(server) {
  server.tool("list_dm_conversations", "List recent Instagram Direct Message conversations", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    limit: z.number().default(10),
  }, async ({ account, limit }) => {
    const { igId, token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${igId}/conversations?platform=instagram&fields=id,participants,messages.limit(5){id,message,from,created_time}&limit=${limit}&access_token=${token}`);
    return ok(await res.json());
  });
}
