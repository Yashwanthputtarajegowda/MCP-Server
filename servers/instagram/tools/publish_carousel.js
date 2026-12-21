import { z } from "zod";
import { GRAPH_BASE, getCredentials, extractUsername, waitForMediaContainer, ok } from "../lib.js";

export function register(server) {
  server.tool("publish_carousel", "Publish a multi-image carousel post (2-10 images)", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    image_urls: z.array(z.string().url()).min(2).max(10),
    caption: z.string().optional().default(""),
    collaborators: z.array(z.string()).max(3).optional(),
  }, async ({ account, image_urls, caption, collaborators }) => {
    const { igId, token } = getCredentials(account);
    const childIds = [];
    for (const img of image_urls) {
      const r = await fetch(`${GRAPH_BASE}/${igId}/media`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image_url: img, is_carousel_item: true, access_token: token }),
      });
      const d = await r.json();
      if (!d.id) return ok(d);
      childIds.push(d.id);
    }
    const cRes = await fetch(`${GRAPH_BASE}/${igId}/media`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        media_type: "CAROUSEL",
        children: childIds,
        caption,
        ...(collaborators?.length ? { collaborators: collaborators.map((u) => u.replace(/^@/, "")) } : {}),
        access_token: token,
      }),
    });
    const cData = await cRes.json();
    if (!cData.id) return ok(cData);
    await waitForMediaContainer(cData.id, token, 12, 2000);
    const pRes = await fetch(`${GRAPH_BASE}/${igId}/media_publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ creation_id: cData.id, access_token: token }),
    });
    return ok(await pRes.json());
  });
}
