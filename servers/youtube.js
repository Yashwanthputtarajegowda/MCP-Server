import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

const YT_BASE = "https://www.googleapis.com/youtube/v3";
const YT_UPLOAD_BASE = "https://www.googleapis.com/upload/youtube/v3";
const YT_ANALYTICS_BASE = "https://youtubeanalytics.googleapis.com/v2";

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

async function ytFetch(path, options = {}, useOAuth = true, baseUrl = YT_BASE) {
  let url = `${baseUrl}${path}`;
  const headers = { ...(options.headers || {}) };
  if (useOAuth && process.env.YOUTUBE_REFRESH_TOKEN) {
    const token = await getYoutubeAccessToken();
    headers.Authorization = `Bearer ${token}`;
  } else if (process.env.YOUTUBE_API_KEY && baseUrl === YT_BASE) {
    url += `${url.includes("?") ? "&" : "?"}key=${process.env.YOUTUBE_API_KEY}`;
  } else {
    throw new Error("Missing YouTube OAuth credentials or YOUTUBE_API_KEY.");
  }
  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  if (!text) return { status: res.status };
  try {
    return JSON.parse(text);
  } catch {
    return { status: res.status, raw: text };
  }
}

const ok = (data) => ({
  content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
});

export function createYoutubeServer() {
  const server = new McpServer({ name: "youtube-mcp", version: "3.0.0" });

  // --- Channel Management ---
  server.tool("get_my_channel", "Fetch authenticated YouTube channel details and stats", {}, async () =>
    ok(await ytFetch("/channels?part=snippet,statistics,brandingSettings,contentDetails&mine=true"))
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

  // --- Videos & Uploads ---
  server.tool("list_my_videos", "List most recent videos and Shorts uploaded to the channel", {
    max_results: z.number().min(1).max(50).default(15),
  }, async ({ max_results }) => ok(await ytFetch(`/search?part=snippet&forMine=true&type=video&order=date&maxResults=${max_results}`)));

  server.tool("get_popular_videos", "List top performing videos on the channel sorted by view count", {
    max_results: z.number().min(1).max(50).default(10),
  }, async ({ max_results }) => ok(await ytFetch(`/search?part=snippet&forMine=true&type=video&order=viewCount&maxResults=${max_results}`)));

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

  // --- Video Ratings & Captions ---
  server.tool("rate_video", "Like, dislike, or remove rating on a YouTube video", {
    video_id: z.string(),
    rating: z.enum(["like", "dislike", "none"]),
  }, async ({ video_id, rating }) => ok(await ytFetch(`/videos/rate?id=${video_id}&rating=${rating}`, { method: "POST" })));

  server.tool("get_video_rating", "Check whether the authenticated user liked or disliked a video", {
    video_id: z.string(),
  }, async ({ video_id }) => ok(await ytFetch(`/videos/getRating?id=${video_id}`)));

  server.tool("list_captions", "List subtitle and caption tracks available on a YouTube video", {
    video_id: z.string(),
  }, async ({ video_id }) => ok(await ytFetch(`/captions?part=snippet&videoId=${video_id}`)));

  // --- Comments & Replies (Full Suite) ---
  server.tool("list_video_comments", "Fetch top-level comments AND inline replies on a YouTube video", {
    video_id: z.string(),
    max_results: z.number().min(1).max(100).default(20),
    order: z.enum(["time", "relevance"]).default("time"),
  }, async ({ video_id, max_results, order }) => ok(await ytFetch(`/commentThreads?part=snippet,replies&videoId=${video_id}&maxResults=${max_results}&order=${order}`)));

  server.tool("list_comment_replies", "Fetch all replies (including your own replies) under a specific parent comment ID", {
    parent_comment_id: z.string().describe("Top-level comment ID to read replies for"),
    max_results: z.number().min(1).max(100).default(50),
  }, async ({ parent_comment_id, max_results }) => ok(await ytFetch(`/comments?part=snippet&parentId=${parent_comment_id}&maxResults=${max_results}&textFormat=plainText`)));

  server.tool("list_all_channel_comments", "Fetch recent comments and replies across the entire channel", {
    channel_id: z.string().describe("Your YouTube Channel ID"),
    max_results: z.number().min(1).max(100).default(25),
  }, async ({ channel_id, max_results }) => ok(await ytFetch(`/commentThreads?part=snippet,replies&allThreadsRelatedToChannelId=${channel_id}&maxResults=${max_results}&order=time`)));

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

  server.tool("update_comment", "Edit/update the text of an existing comment or reply", {
    comment_id: z.string(),
    new_text: z.string(),
  }, async ({ comment_id, new_text }) => ok(await ytFetch("/comments?part=snippet", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: comment_id, snippet: { textOriginal: new_text } }),
  })));

  server.tool("set_comment_moderation_status", "Approve, hold for review, or reject spam comments", {
    comment_ids: z.array(z.string()).min(1).describe("Array of comment IDs to moderate"),
    moderation_status: z.enum(["published", "heldForReview", "rejected"]),
    ban_author: z.boolean().default(false),
  }, async ({ comment_ids, moderation_status, ban_author }) => {
    const idsParam = comment_ids.map(encodeURIComponent).join(",");
    return ok(await ytFetch(`/comments/setModerationStatus?id=${idsParam}&moderationStatus=${moderation_status}&banAuthor=${ban_author}`, {
      method: "POST",
    }));
  });

  server.tool("delete_comment", "Delete a YouTube comment or reply by ID", {
    comment_id: z.string(),
  }, async ({ comment_id }) => ok(await ytFetch(`/comments?id=${comment_id}`, { method: "DELETE" })));

  // --- Playlists ---
  server.tool("list_playlists", "List all playlists on the channel", {}, async () =>
    ok(await ytFetch("/playlists?part=snippet,contentDetails,status&mine=true&maxResults=50"))
  );

  server.tool("list_playlist_items", "List all videos inside a specific playlist with their playlist_item_id", {
    playlist_id: z.string(),
    max_results: z.number().min(1).max(50).default(50),
  }, async ({ playlist_id, max_results }) => ok(await ytFetch(`/playlistItems?part=snippet,contentDetails,status&playlistId=${playlist_id}&maxResults=${max_results}`)));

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

  // --- Search, Subscriptions & Analytics ---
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

  server.tool("unsubscribe_channel", "Unsubscribe from a YouTube channel using subscription_id from list_subscriptions", {
    subscription_id: z.string(),
  }, async ({ subscription_id }) => ok(await ytFetch(`/subscriptions?id=${subscription_id}`, { method: "DELETE" })));

  server.tool("get_channel_analytics", "Fetch channel views, watch time, and subscriber gains between two dates (YYYY-MM-DD)", {
    start_date: z.string().describe("Start date in YYYY-MM-DD format"),
    end_date: z.string().describe("End date in YYYY-MM-DD format"),
    metrics: z.string().default("views,estimatedMinutesWatched,averageViewDuration,subscribersGained,subscribersLost"),
  }, async ({ start_date, end_date, metrics }) => {
    const query = `/reports?ids=channel==MINE&startDate=${start_date}&endDate=${end_date}&metrics=${encodeURIComponent(metrics)}`;
    return ok(await ytFetch(query, {}, true, YT_ANALYTICS_BASE));
  });

  return server;
}
