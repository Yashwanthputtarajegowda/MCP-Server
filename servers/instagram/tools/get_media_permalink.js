import { z } from "zod";
import { GRAPH_BASE, getCredentials, ok, waitForMediaContainer } from "../lib.js";

export function register(server) {

  server.tool(
    "get_media_permalink",
    "Shortcode and permalink for one media item",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs").describe("Which connected account"),
      media_id: z.string().describe("The media id"),
    },
    async ({ account, media_id }) => {
      const { token } = getCredentials(account);
      if (!token) return ok({ error: `${account} is not configured` });
      const url = `${GRAPH_BASE}/${media_id}?fields=id,permalink,shortcode,media_type,timestamp&access_token=${token}`;
      return ok({ account, media_id, data: await (await fetch(url)).json() });
    }
  );
}
