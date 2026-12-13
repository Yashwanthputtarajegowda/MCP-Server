import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

const GRAPH_BASE = "https://graph.facebook.com/v21.0";

function getCredentials(account) {
  if (account === "yashwanth_puttarajegowda") {
    return {
      igId: process.env.IG_YASHWANTH_ID,
      token: process.env.IG_YASHWANTH_TOKEN || process.env.IG_ACCESS_TOKEN,
    };
  }
  return {
    igId: process.env.IG_GOWDRUVLOGS_ID,
    token: process.env.IG_GOWDRUVLOGS_TOKEN || process.env.IG_ACCESS_TOKEN,
  };
}

export function createInstagramServer() {
  const server = new McpServer({
    name: "instagram-mcp",
    version: "1.0.0",
  });

  server.tool(
    "get_profile_info",
    "Fetch Instagram profile bio, followers count, and media count",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    },
    async ({ account }) => {
      const { igId, token } = getCredentials(account);
      if (!igId || !token) {
        return { content: [{ type: "text", text: "Missing Instagram credentials in environment variables." }] };
      }

      const url = `${GRAPH_BASE}/${igId}?fields=id,username,name,biography,followers_count,follows_count,media_count&access_token=${token}`;
      const res = await fetch(url);
      const data = await res.json();
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    }
  );

  server.tool(
    "publish_photo_post",
    "Publish a single image post to Instagram feed using a public HTTPS image URL",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
      image_url: z.string().url().describe("Public HTTPS URL of JPG/PNG image"),
      caption: z.string().optional().default(""),
    },
    async ({ account, image_url, caption }) => {
      const { igId, token } = getCredentials(account);
      if (!igId || !token) {
        return { content: [{ type: "text", text: "Missing Instagram credentials in environment variables." }] };
      }

      const createRes = await fetch(`${GRAPH_BASE}/${igId}/media`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image_url, caption, access_token: token }),
      });
      const createData = await createRes.json();
      if (!createData.id) {
        return { content: [{ type: "text", text: `Failed to create media container: ${JSON.stringify(createData)}` }] };
      }

      const publishRes = await fetch(`${GRAPH_BASE}/${igId}/media_publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ creation_id: createData.id, access_token: token }),
      });
      const publishData = await publishRes.json();
      return { content: [{ type: "text", text: JSON.stringify(publishData, null, 2) }] };
    }
  );

  server.tool(
    "publish_story",
    "Publish a 24-hour Instagram Story using a public HTTPS image or video URL",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
      media_type: z.enum(["IMAGE", "VIDEO"]).default("IMAGE"),
      media_url: z.string().url(),
    },
    async ({ account, media_type, media_url }) => {
      const { igId, token } = getCredentials(account);
      if (!igId || !token) {
        return { content: [{ type: "text", text: "Missing Instagram credentials in environment variables." }] };
      }

      const payload = {
        media_type: "STORIES",
        access_token: token,
        ...(media_type === "VIDEO" ? { video_url: media_url } : { image_url: media_url }),
      };

      const createRes = await fetch(`${GRAPH_BASE}/${igId}/media`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const createData = await createRes.json();
      if (!createData.id) {
        return { content: [{ type: "text", text: `Story container error: ${JSON.stringify(createData)}` }] };
      }

      const publishRes = await fetch(`${GRAPH_BASE}/${igId}/media_publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ creation_id: createData.id, access_token: token }),
      });
      const publishData = await publishRes.json();
      return { content: [{ type: "text", text: JSON.stringify(publishData, null, 2) }] };
    }
  );

  return server;
}
