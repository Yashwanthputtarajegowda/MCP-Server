import { z } from "zod";
import { GRAPH_BASE, getCredentials, extractUsername, waitForMediaContainer, ok } from "../lib.js";

export function register(server) {
  server.tool("publish_story", "Publish a 24-hour Instagram Story (IMAGE or VIDEO, auto-waits for video processing)", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    media_type: z.enum(["IMAGE", "VIDEO"]),
    media_url: z.string().url(),
  }, async ({ account, media_type, media_url }) => {
    const { igId, token } = getCredentials(account);
    const payload = {
      media_type: "STORIES",
      access_token: token,
      ...(media_type === "VIDEO" ? { video_url: media_url } : { image_url: media_url }),
    };
    const cRes = await fetch(`${GRAPH_BASE}/${igId}/media`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const cData = await cRes.json();
    if (!cData.id) return ok(cData);
    await waitForMediaContainer(cData.id, token, media_type === "VIDEO" ? 20 : 8, 3000);
    const pRes = await fetch(`${GRAPH_BASE}/${igId}/media_publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ creation_id: cData.id, access_token: token }),
    });
    return ok(await pRes.json());
  });
}
