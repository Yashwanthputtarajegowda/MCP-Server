import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

const YT_BASE = "https://www.googleapis.com/youtube/v3";

export function createYoutubeServer() {
  const server = new McpServer({
    name: "youtube-mcp",
    version: "1.0.0",
  });

  server.tool(
    "get_channel_stats",
    "Get subscriber count, total views, and video count for a YouTube channel",
    {
      channel_id: z.string().optional().describe("YouTube Channel ID (defaults to YOUTUBE_CHANNEL_ID env var)"),
    },
    async ({ channel_id }) => {
      const apiKey = process.env.YOUTUBE_API_KEY;
      const targetId = channel_id || process.env.YOUTUBE_CHANNEL_ID;
      if (!apiKey || !targetId) {
        return { content: [{ type: "text", text: "Missing YOUTUBE_API_KEY or YOUTUBE_CHANNEL_ID in environment variables." }] };
      }

      const url = `${YT_BASE}/channels?part=snippet,statistics&id=${targetId}&key=${apiKey}`;
      const res = await fetch(url);
      const data = await res.json();
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    }
  );

  server.tool(
    "list_latest_videos",
    "Fetch latest uploaded videos from the YouTube channel",
    {
      channel_id: z.string().optional(),
      max_results: z.number().min(1).max(25).default(5),
    },
    async ({ channel_id, max_results }) => {
      const apiKey = process.env.YOUTUBE_API_KEY;
      const targetId = channel_id || process.env.YOUTUBE_CHANNEL_ID;
      if (!apiKey || !targetId) {
        return { content: [{ type: "text", text: "Missing YOUTUBE_API_KEY or YOUTUBE_CHANNEL_ID in environment variables." }] };
      }

      const url = `${YT_BASE}/search?part=snippet&channelId=${targetId}&order=date&type=video&maxResults=${max_results}&key=${apiKey}`;
      const res = await fetch(url);
      const data = await res.json();
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    }
  );

  return server;
}
