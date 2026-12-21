import { z } from "zod";
import { GRAPH_BASE, getCredentials, ok } from "../lib.js";

export function register(server) {

  server.tool(
    "get_media_children",
    "The items inside a carousel post",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs").describe("Which connected account"),
      media_id: z.string().describe("The carousel media id"),
    },
    async ({ account, media_id }) => {
      const { token } = getCredentials(account);
      if (!token) return ok({ error: `${account} is not configured` });
      const url = `${GRAPH_BASE}/${media_id}/children?fields=id,media_type,media_url,thumbnail_url,permalink&access_token=${token}`;
      return ok({ account, media_id, data: await (await fetch(url)).json() });
    }
  );
}
