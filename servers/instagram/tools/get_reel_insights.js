import { z } from "zod";
import { GRAPH_BASE, getCredentials, ok } from "../lib.js";

export function register(server) {

  server.tool(
    "get_reel_insights",
    "Plays, reach, likes, comments, shares and saves for one reel",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs").describe("Which connected account"),
      media_id: z.string().describe("The reel media id"),
    },
    async ({ account, media_id }) => {
      const { token } = getCredentials(account);
      if (!token) return ok({ error: `${account} is not configured` });
      const metrics = "plays,reach,likes,comments,shares,saved";
      const res = await fetch(`${GRAPH_BASE}/${media_id}/insights?metric=${metrics}&access_token=${token}`);
      return ok({ account, media_id, data: await res.json() });
    }
  );
}
