import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

const YT_BASE = "https://www.googleapis.com/youtube/v3";
const YT_UPLOAD_BASE = "https://www.googleapis.com/upload/youtube/v3";

async function getYoutubeAccessToken() {
  const clientId = process.env.YOUTUBE_CLIENT_ID;
  const clientSecret = process.env.YOUTUBE_CLIENT_SECRET;
  const refreshToken = process.env.YOUTUBE_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error("Missing YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, or YOUTUBE_REFRESH_TOKEN.");
  }
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const data = await res.json();
  if (!data.access_token) throw new Error(`YouTube OAuth failed: ${JSON.stringify(data)}`);
  return data.access_token;
}

async function ytFetch(path, options = {}, useOAuth = true) {
  let url = `${YT_BASE}${path}`;
  const headers = { ...(options.headers || {}) };
  if (useOAuth && process.env.YOUTUBE_REFRESH_TOKEN) {
    const token = await getYoutubeAccessToken();
    headers.Authorization = `Bearer ${token}`;
  } else if (process.env.YOUTUBE_API_KEY) {
    url += `${url.includes("?") ? "&" : "?"}key=${process.env.YOUTUBE_API_KEY}`;
  } else {
    throw new Error("Missing YouTube OAuth credentials or YOUTUBE_API_KEY.");
  }
  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  return text ? JSON.parse(text) : { status: res.status };
}

const ok = (data) => ({
  content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
});

export function createYoutubeServer() {
  const server = new McpServer({ name: "youtube-mcp", version: "2.0.0" });

  server.tool("get_my_channel", "Fetch authenticated YouTube channel details and stats", {}, async () =>
    ok(await ytFetch("/channels?part=snippet,statistics,brandingSettings&mine=true"))
  );

  server.tool("update_channel_info", "Update channel title, description, keywords, or country", {
    channel_id: z.string(),
    title: z.string().optional(),
    description: z.string().optional(),
    keywords: z.string().optional(),
    country: z.string().optional(),
  }, async ({ channel_id, title, description, keywords, country }) => ok(await ytFetch("/channels?part=snippet,brandingSettings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: channel_id,
      snippet: { ...(title ? { title } : {}), ...(description ? { description } : {}), ...(country ? { country } : {}) },
      brandingSettings: { channel: { ...(keywords ? { keywords } : {}) } },
    }),
  })));

  server.tool("list_channel_sections", "List homepage shelf sections of the channel", {}, async () =>
    ok(await ytFetch("/channelSections?part=snippet,contentDetails&mine=true"))
  );

  server.tool("list_my_videos", "List most recent videos and Shorts uploaded to the channel", {
    max_results: z.number().min(1).max(50).default(15),
  }, async ({ max_results }) => ok(await ytFetch(`/search?part=snippet&forMine=true&type=video&order=date&maxResults=${max_results}`)));

  server.tool("get_video_details", "Fetch statistics, duration, tags, and privacy status for a video", {
    video_id: z.string(),
  }, async ({ video_id }) => ok(await ytFetch(`/videos?part=snippet,statistics,contentDetails,status&id=${video_id}`)));

  server.tool("upload_video_from_url", "Download an MP4 video from a public HTTPS URL and upload to YouTube", {
    video_url: z.string().url(),
    title: z.string(),
    description: z.string().optional().default(""),
    tags: z.array(z.string()).optional(),
    category_id: z.string().default("22"),
    privacy_status: z.enum(["public", "unlisted", "private"]).default("private"),
  }, async ({ video_url, title, description, tags, category_id, privacy_status }) => {
    const token = await getYoutubeAccessToken();
    const videoRes = await fetch(video_url);
    const buffer = Buffer.from(await videoRes.arrayBuffer());

    const initRes = await fetch(`${YT_UPLOAD_BASE}/videos?uploadType=resumable&part=snippet,status`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "X-Upload-Content-Length": String(buffer.length),
        "X-Upload-Content-Type": "video/mp4",
      },
      body: JSON.stringify({
        snippet: { title, description, tags, categoryId: category_id },
        status: { privacyStatus: privacy_status },
      }),
    });
    const uploadUrl = initRes.headers.get("location");
    if (!uploadUrl) return ok({ error: "Failed to initialize upload", details: await initRes.text() });

    const upRes = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": "video/mp4", "Content-Length": String(buffer.length) },
      body: buffer,
    });
    return ok(await upRes.json());
  });

  server.tool("set_video_thumbnail", "Set custom thumbnail for a YouTube video from public image URL", {
    video_id: z.string(),
    image_url: z.string().url(),
  }, async ({ video_id, image_url }) => {
    const token = await getYoutubeAccessToken();
    const imgRes = await fetch(image_url);
    const buffer = Buffer.from(await imgRes.arrayBuffer());
    const res = await fetch(`${YT_UPLOAD_BASE}/thumbnails/set?videoId=${video_id}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": imgRes.headers.get("content-type") || "image/jpeg" },
      body: buffer,
    });
    return ok(await res.json());
  });

  server.tool("update_video_metadata", "Update title, description, tags, category, or privacy status", {
    video_id: z.string(),
    title: z.string(),
    description: z.string().optional(),
    tags: z.array(z.string()).optional(),
    category_id: z.string().default("22"),
    privacy_status: z.enum(["public", "unlisted", "private"]).optional(),
  }, async ({ video_id, title, description, tags, category_id, privacy_status }) => ok(await ytFetch("/videos?part=snippet,status", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: video_id,
      snippet: { title, description, tags, categoryId: category_id },
      ...(privacy_status ? { status: { privacyStatus: privacy_status } } : {}),
    }),
  })));

  server.tool("delete_video", "Permanently delete a video from YouTube", {
    video_id: z.string(),
  }, async ({ video_id }) => ok(await ytFetch(`/videos?id=${video_id}`, { method: "DELETE" })));

  server.tool("list_video_comments", "Fetch top-level comments on a YouTube video", {
    video_id: z.string(),
    max_results: z.number().default(20),
  }, async ({ video_id, max_results }) => ok(await ytFetch(`/commentThreads?part=snippet&videoId=${video_id}&maxResults=${max_results}`)));

  server.tool("post_video_comment", "Post a new top-level comment on a YouTube video", {
    video_id: z.string(),
    comment_text: z.string(),
  }, async ({ video_id, comment_text }) => ok(await ytFetch("/commentThreads?part=snippet", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ snippet: { videoId: video_id, topLevelComment: { snippet: { textOriginal: comment_text } } } }),
  })));

  server.tool("reply_to_comment", "Post a reply to an existing YouTube comment", {
    parent_comment_id: z.string(),
    reply_text: z.string(),
  }, async ({ parent_comment_id, reply_text }) => ok(await ytFetch("/comments?part=snippet", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ snippet: { parentId: parent_comment_id, textOriginal: reply_text } }),
  })));

  server.tool("delete_comment", "Delete a YouTube comment by ID", {
    comment_id: z.string(),
  }, async ({ comment_id }) => ok(await ytFetch(`/comments?id=${comment_id}`, { method: "DELETE" })));

  server.tool("list_playlists", "List all playlists on the channel", {}, async () =>
    ok(await ytFetch("/playlists?part=snippet,contentDetails,status&mine=true&maxResults=50"))
  );

  server.tool("create_playlist", "Create a new playlist", {
    title: z.string(),
    description: z.string().optional().default(""),
    privacy_status: z.enum(["public", "unlisted", "private"]).default("public"),
  }, async ({ title, description, privacy_status }) => ok(await ytFetch("/playlists?part=snippet,status", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ snippet: { title, description }, status: { privacyStatus: privacy_status } }),
  })));

  server.tool("update_playlist", "Update playlist title, description, or privacy", {
    playlist_id: z.string(),
    title: z.string(),
    description: z.string().optional(),
    privacy_status: z.enum(["public", "unlisted", "private"]).optional(),
  }, async ({ playlist_id, title, description, privacy_status }) => ok(await ytFetch("/playlists?part=snippet,status", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: playlist_id,
      snippet: { title, description },
      ...(privacy_status ? { status: { privacyStatus: privacy_status } } : {}),
    }),
  })));

  server.tool("delete_playlist", "Delete a playlist by ID", {
    playlist_id: z.string(),
  }, async ({ playlist_id }) => ok(await ytFetch(`/playlists?id=${playlist_id}`, { method: "DELETE" })));

  server.tool("add_video_to_playlist", "Add a video to a specific playlist", {
    playlist_id: z.string(),
    video_id: z.string(),
  }, async ({ playlist_id, video_id }) => ok(await ytFetch("/playlistItems?part=snippet", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ snippet: { playlistId: playlist_id, resourceId: { kind: "youtube#video", videoId: video_id } } }),
  })));

  server.tool("remove_video_from_playlist", "Remove an item from a playlist using playlist_item_id", {
    playlist_item_id: z.string(),
  }, async ({ playlist_item_id }) => ok(await ytFetch(`/playlistItems?id=${playlist_item_id}`, { method: "DELETE" })));

  server.tool("search_youtube", "Search YouTube for videos, channels, or playlists", {
    query: z.string(),
    type: z.enum(["video", "channel", "playlist"]).default("video"),
    max_results: z.number().default(10),
  }, async ({ query, type, max_results }) => ok(await ytFetch(`/search?part=snippet&q=${encodeURIComponent(query)}&type=${type}&maxResults=${max_results}`)));

  server.tool("list_subscriptions", "List channels subscribed to by the authenticated account", {
    max_results: z.number().default(25),
  }, async ({ max_results }) => ok(await ytFetch(`/subscriptions?part=snippet&mine=true&maxResults=${max_results}`)));

  server.tool("subscribe_channel", "Subscribe to a YouTube channel by Channel ID", {
    channel_id: z.string(),
  }, async ({ channel_id }) => ok(await ytFetch("/subscriptions?part=snippet", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ snippet: { resourceId: { kind: "youtube#channel", channelId: channel_id } } }),
  })));

  return server;
}
