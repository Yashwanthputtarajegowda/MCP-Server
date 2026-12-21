import { z } from "zod";
import { GRAPH_BASE, getCredentials, extractUsername, waitForMediaContainer, ok } from "../lib.js";

export function register(server) {
  server.tool("list_connected_accounts", "List configured Instagram accounts and verify token validity", {}, async () => {
    const accounts = ["gowdruvlogs", "yashwanth_puttarajegowda"];
    const results = {};
    for (const acc of accounts) {
      const { igId, token } = getCredentials(acc);
      if (!igId || !token) {
        results[acc] = { configured: false };
        continue;
      }
      const res = await fetch(`${GRAPH_BASE}/${igId}?fields=id,username,name,followers_count,media_count&access_token=${token}`);
      results[acc] = await res.json();
    }
    return ok(results);
  });
}
