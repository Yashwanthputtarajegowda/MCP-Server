import { z } from "zod";
import { GRAPH_BASE, getCredentials, ok, waitForMediaContainer } from "../lib.js";

export function register(server) {

  server.tool(
    "publish_video",
    "Publish a feed video from a public URL",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs").describe("Which connected account"),
      video_url: z.string().url().describe("Public https URL of the video"),
      caption: z.string().default("").describe("Caption"),
    },
    async ({ account, video_url, caption }) => {
      const { igId, token } = getCredentials(account);
      if (!igId || !token) return ok({ error: `${account} is not configured` });
      const createUrl = `${GRAPH_BASE}/${igId}/media?media_type=VIDEO&video_url=${encodeURIComponent(video_url)}&caption=${encodeURIComponent(caption)}&access_token=${token}`;
      const created = await (await fetch(createUrl, { method: "POST" })).json();
      if (!created.id) return ok({ account, error: "Container was not created", created });
      await waitForMediaContainer(created.id, token);
      const publish = await (await fetch(`${GRAPH_BASE}/${igId}/media_publish?creation_id=${created.id}&access_token=${token}`, { method: "POST" })).json();
      return ok({ account, container: created.id, published: publish });
    }
  );
}
