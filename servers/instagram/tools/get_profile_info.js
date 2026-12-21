import { z } from "zod";
import { GRAPH_BASE, getCredentials, extractUsername, waitForMediaContainer, ok } from "../lib.js";

export function register(server) {
  server.tool("get_profile_info", "Get profile details, bio, website, media count, and followers count", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
  }, async ({ account }) => {
    const { igId, token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${igId}?fields=id,username,name,biography,website,followers_count,follows_count,media_count,profile_picture_url&access_token=${token}`);
    return ok(await res.json());
  });
}
