import { z } from "zod";
import { GRAPH_BASE, getCredentials, extractUsername, waitForMediaContainer, ok } from "../lib.js";

export function register(server) {
  server.tool("publish_reel", "Publish an Instagram Reel (auto-waits until video processing finishes) with optional cover_url & collaborators", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    video_url: z.string().url(),
    caption: z.string().optional().default(""),
    cover_url: z.string().url().optional().describe("Optional public HTTPS image URL for Reel cover"),
    share_to_feed: z.boolean().default(true),
    collaborators: z.array(z.string()).max(3).optional().describe("Up to 3 Instagram usernames to invite as collaborators"),
  }, async ({ account, video_url, caption, cover_url, share_to_feed, collaborators }) => {
    const { igId, token } = getCredentials(account);
    const cRes = await fetch(`${GRAPH_BASE}/${igId}/media`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        media_type: "REELS",
        video_url,
        caption,
        share_to_feed,
        ...(cover_url ? { cover_url } : {}),
        ...(collaborators?.length ? { collaborators: collaborators.map((u) => u.replace(/^@/, "")) } : {}),
        access_token: token,
      }),
    });
    const cData = await cRes.json();
    if (!cData.id) return ok(cData);
    await waitForMediaContainer(cData.id, token, 20, 3000);
    const pRes = await fetch(`${GRAPH_BASE}/${igId}/media_publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ creation_id: cData.id, access_token: token }),
    });
    return ok(await pRes.json());
  });
}
