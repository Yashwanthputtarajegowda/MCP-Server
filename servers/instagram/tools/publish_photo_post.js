import { z } from "zod";
import { GRAPH_BASE, getCredentials, extractUsername, waitForMediaContainer, ok } from "../lib.js";

export function register(server) {
  server.tool("publish_photo_post", "Publish a single image post to Instagram feed with optional collaborators and alt text", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    image_url: z.string().url(),
    caption: z.string().optional().default(""),
    alt_text: z.string().optional(),
    collaborators: z.array(z.string()).max(3).optional().describe("Up to 3 Instagram usernames to invite as collaborators"),
  }, async ({ account, image_url, caption, alt_text, collaborators }) => {
    const { igId, token } = getCredentials(account);
    const cRes = await fetch(`${GRAPH_BASE}/${igId}/media`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        image_url,
        caption,
        ...(alt_text ? { alt_text } : {}),
        ...(collaborators?.length ? { collaborators: collaborators.map((u) => u.replace(/^@/, "")) } : {}),
        access_token: token,
      }),
    });
    const cData = await cRes.json();
    if (!cData.id) return ok(cData);
    await waitForMediaContainer(cData.id, token, 10, 2000);
    const pRes = await fetch(`${GRAPH_BASE}/${igId}/media_publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ creation_id: cData.id, access_token: token }),
    });
    return ok(await pRes.json());
  });
}
