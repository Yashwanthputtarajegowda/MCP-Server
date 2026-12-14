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

function extractVideoId(input) {
  const trimmed = input.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) return trimmed;
  const patterns = [
    /[?&]v=([A-Za-z0-9_-]{11})/,
    /youtu\.be\/([A-Za-z0-9_-]{11})/,
    /youtube\.com\/shorts\/([A-Za-z0-9_-]{11})/,
    /youtube\.com\/embed\/([A-Za-z0-9_-]{11})/,
    /youtube\.com\/live\/([A-Za-z0-9_-]{11})/,
  ];
  for (const rx of patterns) {
    const m = trimmed.match(rx);
    if (m) return m[1];
  }
  return null;
}

function formatDateUTC(date) {
  return date.toISOString().slice(0, 10);
}

function getPastDateUTC(daysAgo) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return formatDateUTC(d);
}

function parseAnalyticsRows(report) {
  if (!report || report.error || !Array.isArray(report.columnHeaders)) return [];
  const headers = report.columnHeaders.map((h) => h.name);
  return (report.rows || []).map((row) => {
    const obj = {};
    headers.forEach((h, i) => {
      obj[h] = row[i];
    });
    return obj;
  });
}

async function resolveChannelId(input) {
  const trimmed = input.trim().replace(/\/+$/, "");
  if (/^UC[A-Za-z0-9_-]{22}$/.test(trimmed)) return trimmed;

  const channelMatch = trimmed.match(/youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})/);
  if (channelMatch) return channelMatch[1];

  let handle = null;
  if (trimmed.startsWith("@")) {
    handle = trimmed;
  } else {
    const handleMatch = trimmed.match(/youtube\.com\/(@[^/?#]+)/);
    if (handleMatch) handle = handleMatch[1];
  }

  if (handle) {
    const cleanHandle = handle.startsWith("@") ? handle.slice(1) : handle;
    const data = await ytFetch(`/channels?part=id,snippet&forHandle=${encodeURIComponent(cleanHandle)}`);
    if (data?.items?.[0]?.id) return data.items[0].id;
  }

  const customMatch = trimmed.match(/youtube\.com\/(?:c|user)\/([^/?#]+)/);
  const queryTerm = customMatch ? customMatch[1] : trimmed;
  const searchData = await ytFetch(`/search?part=snippet&type=channel&maxResults=1&q=${encodeURIComponent(queryTerm)}`);
  const foundId = searchData?.items?.[0]?.snippet?.channelId || searchData?.items?.[0]?.id?.channelId;
  if (!foundId) {
    throw new Error(`Could not resolve YouTube Channel ID from: ${input}`);
  }
  return foundId;
}

const ok = (data) => ({
  content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
});

export function createYoutubeServer() {
  const server = new McpServer({ name: "youtube-mcp", version: "5.1.0" });

  // --- Channel Management, URL Resolver & Branding ---
  server.tool("get_my_channel", "Fetch authenticated YouTube channel details, branding, and stats", {}, async () =>
    ok(await ytFetch("/channels?part=snippet,statistics,brandingSettings,contentDetails,status&mine=true"))
  );

  server.tool("get_channel_by_url_or_handle", "Resolve any YouTube channel link (@handle, /channel/, /c/) or ID to full channel details and stats", {
    channel_input: z.string().describe("Channel URL (e.g. https://youtube.com/@gowdruvlogs), @handle, or UC... ID"),
  }, async ({ channel_input }) => {
    const channelId = await resolveChannelId(channel_input);
    return ok(await ytFetch(`/channels?part=snippet,statistics,brandingSettings,contentDetails&id=${channelId}`));
  });

  server.tool("update_channel_info", "Update channel title, description, keywords, default language, country, or featured trailer video", {
    channel_id: z.string(),
    title: z.string().optional(),
    description: z.string().optional(),
    keywords: z.string().optional(),
    default_language: z.string().optional(),
    country: z.string().optional(),
    unsubscribed_trailer_video_id: z.string().optional().describe("Video ID to feature as channel trailer for non-subscribers"),
  }, async ({ channel_id, title, description, keywords, default_language, country, unsubscribed_trailer_video_id }) => {
    const channelSettings = {
      ...(keywords ? { keywords } : {}),
      ...(unsubscribed_trailer_video_id ? { unsubscribedTrailer: unsubscribed_trailer_video_id } : {}),
    };
    return ok(await ytFetch("/channels?part=snippet,brandingSettings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: channel_id,
        snippet: {
          ...(title ? { title } : {}),
          ...(description ? { description } : {}),
          ...(default_language ? { defaultLanguage: default_language } : {}),
          ...(country ? { country } : {}),
        },
        ...(Object.keys(channelSettings).length ? { brandingSettings: { channel: channelSettings } } : {}),
      }),
    }));
  });

  server.tool("upload_channel_banner", "Upload a banner image from public URL and set it as the YouTube channel banner", {
    channel_id: z.string(),
    image_url: z.string().url().describe("Public HTTPS URL of banner image (recommended 2048x1152)"),
  }, async ({ channel_id, image_url }) => {
    const token = await getYoutubeAccessToken();
    const imgRes = await fetch(image_url);
    const buffer = Buffer.from(await imgRes.arrayBuffer());

    const upRes = await fetch(`${YT_UPLOAD_BASE}/channelBanners/insert`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": imgRes.headers.get("content-type") || "image/jpeg",
      },
      body: buffer,
    });
    const upData = await upRes.json();
    if (!upData.url) return ok({ error: "Banner upload failed", details: upData });

    const setRes = await ytFetch("/channels?part=brandingSettings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: channel_id,
        brandingSettings: { image: { bannerExternalUrl: upData.url } },
      }),
    });
    return ok({ banner_url: upData.url, channel: setRes });
  });

  server.tool("set_channel_watermark", "Upload and set a branding watermark icon overlay on all channel videos", {
    channel_id: z.string(),
    image_url: z.string().url().describe("Public HTTPS URL of PNG/GIF watermark icon image"),
    timing_type: z.enum(["offsetFromStart", "offsetFromEnd"]).default("offsetFromEnd"),
    offset_ms: z.number().default(15000),
    duration_ms: z.number().default(15000),
  }, async ({ channel_id, image_url, timing_type, offset_ms, duration_ms }) => {
    const token = await getYoutubeAccessToken();
    const imgRes = await fetch(image_url);
    const buffer = Buffer.from(await imgRes.arrayBuffer());

    const metadata = JSON.stringify({
      timing: { type: timing_type, offsetMs: String(offset_ms), durationMs: String(duration_ms) },
      position: { type: "corner", cornerPosition: "bottomRight" },
    });

    const boundary = `----SankalpBoundary${Date.now()}`;
    const part1 = Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`);
    const part2Header = Buffer.from(`--${boundary}\r\nContent-Type: ${imgRes.headers.get("content-type") || "image/png"}\r\n\r\n`);
    const endBoundary = Buffer.from(`\r\n--${boundary}--`);
    const multipartBody = Buffer.concat([part1, part2Header, buffer, endBoundary]);

    const res = await fetch(`${YT_UPLOAD_BASE}/watermarks/set?channelId=${channel_id}&uploadType=multipart`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    });
    const text = await res.text();
    return ok(text ? JSON.parse(text) : { status: res.status, message: "Watermark set successfully" });
  });

  server.tool("unset_channel_watermark", "Remove the branding watermark from a YouTube channel", {
    channel_id: z.string(),
  }, async ({ channel_id }) => ok(await ytFetch(`/watermarks/unset?channelId=${channel_id}`, { method: "POST" })));

  server.tool("list_channel_sections", "List homepage shelf sections of the channel", {}, async () =>
    ok(await ytFetch("/channelSections?part=snippet,contentDetails&mine=true"))
  );

  server.tool("list_channel_activities", "List recent channel activity feed events", {
    max_results: z.number().min(1).max(50).default(20),
  }, async ({ max_results }) => ok(await ytFetch(`/activities?part=snippet,contentDetails&mine=true&maxResults=${max_results}`)));

  server.tool("list_video_categories", "List valid YouTube video category IDs for a region (e.g. IN)", {
    region_code: z.string().default("IN"),
  }, async ({ region_code }) => ok(await ytFetch(`/videoCategories?part=snippet&regionCode=${region_code}`, {}, false)));

  // --- Videos, Uploads & Scheduling ---
  server.tool("list_my_videos", "List most recent videos and Shorts uploaded to the channel", {
    max_results: z.number().min(1).max(50).default(15),
  }, async ({ max_results }) => ok(await ytFetch(`/search?part=snippet&forMine=true&type=video&order=date&maxResults=${max_results}`)));

  server.tool("get_popular_videos", "List top performing videos on the channel sorted by view count", {
    max_results: z.number().min(1).max(50).default(10),
  }, async ({ max_results }) => ok(await ytFetch(`/search?part=snippet&forMine=true&type=video&order=viewCount&maxResults=${max_results}`)));

  server.tool("get_video_details", "Fetch statistics, duration, tags, scheduling, and privacy status for a video URL or ID", {
    video_id_or_url: z.string().describe("YouTube Video ID or full URL (watch, shorts, youtu.be)"),
  }, async ({ video_id_or_url }) => {
    const vid = extractVideoId(video_id_or_url) || video_id_or_url;
    return ok(await ytFetch(`/videos?part=snippet,statistics,contentDetails,status&id=${vid}`));
  });

  server.tool("upload_video_from_url", "Upload an MP4 video from public HTTPS URL with optional scheduled publishAt time", {
    video_url: z.string().url(),
    title: z.string(),
    description: z.string().optional().default(""),
    tags: z.array(z.string()).optional(),
    category_id: z.string().default("22"),
    privacy_status: z.enum(["public", "unlisted", "private"]).default("private"),
    publish_at: z.string().optional().describe("ISO 8601 UTC timestamp e.g. 2026-12-15T14:30:00Z (requires privacy_status=private)"),
    made_for_kids: z.boolean().optional(),
    default_language: z.string().optional(),
  }, async ({ video_url, title, description, tags, category_id, privacy_status, publish_at, made_for_kids, default_language }) => {
    const token = await getYoutubeAccessToken();
    const videoRes = await fetch(video_url);
    const buffer = Buffer.from(await videoRes.arrayBuffer());

    const effectivePrivacy = publish_at ? "private" : privacy_status;

    const initRes = await fetch(`${YT_UPLOAD_BASE}/videos?uploadType=resumable&part=snippet,status`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "X-Upload-Content-Length": String(buffer.length),
        "X-Upload-Content-Type": "video/mp4",
      },
      body: JSON.stringify({
        snippet: {
          title,
          description,
          tags,
          categoryId: category_id,
          ...(default_language ? { defaultLanguage: default_language } : {}),
        },
        status: {
          privacyStatus: effectivePrivacy,
          ...(publish_at ? { publishAt: publish_at } : {}),
          ...(made_for_kids !== undefined ? { selfDeclaredMadeForKids: made_for_kids } : {}),
        },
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

  server.tool("update_video_metadata", "Update title, description, tags, category, privacy status, or scheduled publishAt", {
    video_id: z.string(),
    title: z.string(),
    description: z.string().optional(),
    tags: z.array(z.string()).optional(),
    category_id: z.string().default("22"),
    privacy_status: z.enum(["public", "unlisted", "private"]).optional(),
    publish_at: z.string().optional().describe("ISO 8601 UTC timestamp e.g. 2026-12-15T14:30:00Z (requires privacy_status=private)"),
    made_for_kids: z.boolean().optional(),
  }, async ({ video_id, title, description, tags, category_id, privacy_status, publish_at, made_for_kids }) => {
    const statusObj = {
      ...(publish_at ? { privacyStatus: "private", publishAt: publish_at } : privacy_status ? { privacyStatus: privacy_status } : {}),
      ...(made_for_kids !== undefined ? { selfDeclaredMadeForKids: made_for_kids } : {}),
    };
    return ok(await ytFetch("/videos?part=snippet,status", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: video_id,
        snippet: { title, description, tags, categoryId: category_id },
        ...(Object.keys(statusObj).length ? { status: statusObj } : {}),
      }),
    }));
  });

  server.tool("delete_video", "Permanently delete a video from YouTube", {
    video_id: z.string(),
  }, async ({ video_id }) => ok(await ytFetch(`/videos?id=${video_id}`, { method: "DELETE" })));

  // --- Video Ratings & Full Captions CRUD ---
  server.tool("rate_video", "Like, dislike, or remove rating on a YouTube video (accepts ID or URL)", {
    video_id_or_url: z.string(),
    rating: z.enum(["like", "dislike", "none"]),
  }, async ({ video_id_or_url, rating }) => {
    const vid = extractVideoId(video_id_or_url) || video_id_or_url;
    return ok(await ytFetch(`/videos/rate?id=${vid}&rating=${rating}`, { method: "POST" }));
  });

  server.tool("get_video_rating", "Check whether the authenticated user liked or disliked a video", {
    video_id_or_url: z.string(),
  }, async ({ video_id_or_url }) => {
    const vid = extractVideoId(video_id_or_url) || video_id_or_url;
    return ok(await ytFetch(`/videos/getRating?id=${vid}`));
  });

  server.tool("list_captions", "List subtitle and caption tracks available on a YouTube video", {
    video_id: z.string(),
  }, async ({ video_id }) => ok(await ytFetch(`/captions?part=snippet&videoId=${video_id}`)));

  server.tool("upload_caption", "Upload a new subtitle/caption track (SRT/VTT text) to a YouTube video", {
    video_id: z.string(),
    language: z.string().default("kn").describe("ISO language code e.g. kn, en, hi"),
    name: z.string().default("Kannada").describe("Track display name"),
    caption_text: z.string().describe("Full SRT or WebVTT subtitle content"),
    is_draft: z.boolean().default(false),
  }, async ({ video_id, language, name, caption_text, is_draft }) => {
    const token = await getYoutubeAccessToken();
    const metadata = JSON.stringify({
      snippet: { videoId: video_id, language, name, isDraft: is_draft },
    });
    const boundary = `----SankalpCaption${Date.now()}`;
    const body = [
      `--${boundary}`,
      "Content-Type: application/json; charset=UTF-8",
      "",
      metadata,
      `--${boundary}`,
      "Content-Type: text/plain; charset=UTF-8",
      "",
      caption_text,
      `--${boundary}--`,
    ].join("\r\n");

    const res = await fetch(`${YT_UPLOAD_BASE}/captions?uploadType=multipart&part=snippet`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body,
    });
    return ok(await res.json());
  });

  server.tool("update_caption", "Edit/replace an existing caption track text or draft status", {
    caption_id: z.string(),
    caption_text: z.string().optional().describe("Updated SRT or WebVTT subtitle content"),
    is_draft: z.boolean().optional(),
  }, async ({ caption_id, caption_text, is_draft }) => {
    const token = await getYoutubeAccessToken();
    const metadata = JSON.stringify({
      id: caption_id,
      ...(is_draft !== undefined ? { snippet: { isDraft: is_draft } } : {}),
    });

    if (!caption_text) {
      return ok(await ytFetch("/captions?part=snippet", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: metadata,
      }));
    }

    const boundary = `----SankalpCaptionUpd${Date.now()}`;
    const body = [
      `--${boundary}`,
      "Content-Type: application/json; charset=UTF-8",
      "",
      metadata,
      `--${boundary}`,
      "Content-Type: text/plain; charset=UTF-8",
      "",
      caption_text,
      `--${boundary}--`,
    ].join("\r\n");

    const res = await fetch(`${YT_UPLOAD_BASE}/captions?uploadType=multipart&part=snippet`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body,
    });
    return ok(await res.json());
  });

  server.tool("download_caption", "Download the text of a caption track by caption ID", {
    caption_id: z.string(),
    tfmt: z.enum(["srt", "vtt", "sbv"]).default("srt"),
  }, async ({ caption_id, tfmt }) => {
    const token = await getYoutubeAccessToken();
    const res = await fetch(`${YT_BASE}/captions/${caption_id}?tfmt=${tfmt}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const text = await res.text();
    return ok({ caption_id, format: tfmt, content: text });
  });

  server.tool("delete_caption", "Delete a caption track by caption ID", {
    caption_id: z.string(),
  }, async ({ caption_id }) => ok(await ytFetch(`/captions?id=${caption_id}`, { method: "DELETE" })));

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

  server.tool("set_comment_moderation_status", "Approve, hold for review, or reject spam comments (set ban_author=true to hide user from channel)", {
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

  // --- Search, Smart Subscriptions (by Link/Handle/ID), Subscribers & Analytics ---
  server.tool("search_youtube", "Search YouTube for videos, channels, or playlists", {
    query: z.string(),
    type: z.enum(["video", "channel", "playlist"]).default("video"),
    max_results: z.number().default(10),
  }, async ({ query, type, max_results }) => ok(await ytFetch(`/search?part=snippet&q=${encodeURIComponent(query)}&type=${type}&maxResults=${max_results}`)));

  server.tool("list_subscriptions", "List channels subscribed to by the authenticated account", {
    max_results: z.number().default(25),
  }, async ({ max_results }) => ok(await ytFetch(`/subscriptions?part=snippet&mine=true&maxResults=${max_results}`)));

  server.tool("list_my_subscribers", "List public subscribers who subscribed to your YouTube channel", {
    max_results: z.number().min(1).max(50).default(25),
  }, async ({ max_results }) => ok(await ytFetch(`/subscriptions?part=snippet,subscriberSnippet&mySubscribers=true&maxResults=${max_results}`)));

  server.tool("subscribe_channel", "Subscribe to any YouTube channel by pasting its URL, @handle, or Channel ID", {
    channel_url_or_id: z.string().describe("Channel URL (https://youtube.com/@name), @handle, or UC... Channel ID"),
  }, async ({ channel_url_or_id }) => {
    const channelId = await resolveChannelId(channel_url_or_id);
    const res = await ytFetch("/subscriptions?part=snippet", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ snippet: { resourceId: { kind: "youtube#channel", channelId } } }),
    });
    return ok({ resolved_channel_id: channelId, subscription: res });
  });

  server.tool("unsubscribe_channel", "Unsubscribe from a YouTube channel using its URL, @handle, Channel ID, or subscription_id", {
    channel_url_or_subscription_id: z.string().describe("Channel URL, @handle, UC... Channel ID, or subscription_id"),
  }, async ({ channel_url_or_subscription_id }) => {
    const trimmed = channel_url_or_subscription_id.trim();
    let subId = trimmed;
    if (trimmed.includes("youtube.com") || trimmed.startsWith("@") || /^UC[A-Za-z0-9_-]{22}$/.test(trimmed)) {
      const channelId = await resolveChannelId(trimmed);
      const check = await ytFetch(`/subscriptions?part=id&mine=true&forChannelId=${channelId}`);
      subId = check?.items?.[0]?.id;
      if (!subId) {
        return ok({ error: "You are not currently subscribed to this channel", resolved_channel_id: channelId });
      }
    }
    return ok(await ytFetch(`/subscriptions?id=${subId}`, { method: "DELETE" }));
  });

  server.tool("get_channel_analytics", "Fetch channel views, watch time, and subscriber gains between two dates (YYYY-MM-DD)", {
    start_date: z.string().describe("Start date in YYYY-MM-DD format"),
    end_date: z.string().describe("End date in YYYY-MM-DD format"),
    metrics: z.string().default("views,estimatedMinutesWatched,averageViewDuration,subscribersGained,subscribersLost"),
  }, async ({ start_date, end_date, metrics }) => {
    const query = `/reports?ids=channel==MINE&startDate=${start_date}&endDate=${end_date}&metrics=${encodeURIComponent(metrics)}`;
    return ok(await ytFetch(query, {}, true, YT_ANALYTICS_BASE));
  });

  server.tool("get_video_analytics", "Fetch views, watch time, likes, shares, and subscriber gain for a specific video ID or URL", {
    video_id_or_url: z.string(),
    start_date: z.string().describe("Start date in YYYY-MM-DD format"),
    end_date: z.string().describe("End date in YYYY-MM-DD format"),
    metrics: z.string().default("views,estimatedMinutesWatched,averageViewDuration,likes,comments,shares,subscribersGained"),
  }, async ({ video_id_or_url, start_date, end_date, metrics }) => {
    const vid = extractVideoId(video_id_or_url) || video_id_or_url;
    const query = `/reports?ids=channel==MINE&filters=video==${vid}&startDate=${start_date}&endDate=${end_date}&metrics=${encodeURIComponent(metrics)}`;
    return ok(await ytFetch(query, {}, true, YT_ANALYTICS_BASE));
  });

  // --- Monetization & Deep Analytics Suite ---
  server.tool(
    "check_monetization_progress",
    "Check live YouTube Partner Program (YPP) monetization eligibility progress (subscribers, 90-day Shorts engaged views, and 365-day long-form watch hours)",
    {},
    async () => {
      const endDate = formatDateUTC(new Date());
      const start90 = getPastDateUTC(90);
      const start365 = getPastDateUTC(365);

      const [chData, shortsPrimary, vodReport] = await Promise.all([
        ytFetch("/channels?part=snippet,statistics,status&mine=true"),
        ytFetch(
          `/reports?ids=channel==MINE&startDate=${start90}&endDate=${endDate}&metrics=views,engagedViews,estimatedMinutesWatched,subscribersGained&filters=creatorContentType==SHORTS`,
          {},
          true,
          YT_ANALYTICS_BASE
        ),
        ytFetch(
          `/reports?ids=channel==MINE&startDate=${start365}&endDate=${endDate}&metrics=views,estimatedMinutesWatched,averageViewDuration,subscribersGained&filters=creatorContentType==VIDEO_ON_DEMAND`,
          {},
          true,
          YT_ANALYTICS_BASE
        ),
      ]);

      let shortsReport = shortsPrimary;
      if (shortsReport?.error) {
        shortsReport = await ytFetch(
          `/reports?ids=channel==MINE&startDate=${start90}&endDate=${endDate}&metrics=views,estimatedMinutesWatched,subscribersGained&filters=creatorContentType==SHORTS`,
          {},
          true,
          YT_ANALYTICS_BASE
        );
      }

      const channel = chData?.items?.[0] || {};
      const subs = Number(channel.statistics?.subscriberCount || 0);
      const shortsRow = parseAnalyticsRows(shortsReport)[0] || {};
      const vodRow = parseAnalyticsRows(vodReport)[0] || {};

      const shortsViews = Number(shortsRow.views || 0);
      const shortsEngagedViews = Number(shortsRow.engagedViews ?? shortsViews);
      const vodMinutes = Number(vodRow.estimatedMinutesWatched || 0);
      const vodWatchHours = Math.round((vodMinutes / 60) * 100) / 100;

      const pct = (val, target) => Math.min(100, Number(((val / target) * 100).toFixed(2)));

      return ok({
        channel_id: channel.id || null,
        channel_title: channel.snippet?.title?.trim() || "",
        is_monetization_enabled: Boolean(channel.status?.isChannelMonetizationEnabled),
        long_uploads_status: channel.status?.longUploadsStatus || "unknown",
        windows: {
          shorts_window: `${start90} to ${endDate} (90 days)`,
          watch_hours_window: `${start365} to ${endDate} (365 days)`,
        },
        current_metrics: {
          subscribers: subs,
          shorts_90d_engaged_views: shortsEngagedViews,
          shorts_90d_total_views: shortsViews,
          longform_365d_watch_hours: vodWatchHours,
          longform_365d_watch_minutes: vodMinutes,
        },
        expanded_ypp_500: {
          subscribers: { current: subs, target: 500, remaining: Math.max(0, 500 - subs), percent: pct(subs, 500) },
          shorts_90d_views: {
            current: shortsEngagedViews,
            target: 3000000,
            remaining: Math.max(0, 3000000 - shortsEngagedViews),
            percent: pct(shortsEngagedViews, 3000000),
          },
          watch_hours_365d: {
            current: vodWatchHours,
            target: 3000,
            remaining: Math.max(0, Number((3000 - vodWatchHours).toFixed(2))),
            percent: pct(vodWatchHours, 3000),
          },
        },
        full_ypp_1000: {
          subscribers: { current: subs, target: 1000, remaining: Math.max(0, 1000 - subs), percent: pct(subs, 1000) },
          shorts_90d_views: {
            current: shortsEngagedViews,
            target: 10000000,
            remaining: Math.max(0, 10000000 - shortsEngagedViews),
            percent: pct(shortsEngagedViews, 10000000),
          },
          watch_hours_365d: {
            current: vodWatchHours,
            target: 4000,
            remaining: Math.max(0, Number((4000 - vodWatchHours).toFixed(2))),
            percent: pct(vodWatchHours, 4000),
          },
        },
        note: "YouTube Studio Earn tab applies internal validity filters; these metrics reflect the closest official YouTube Analytics API counters.",
      });
    }
  );

  server.tool(
    "get_daily_analytics_report",
    "Fetch day-by-day YouTube channel analytics breakdown (views, engaged views, watch time, subscriber changes)",
    {
      start_date: z.string().optional().describe("Start date YYYY-MM-DD (defaults to 14 days ago)"),
      end_date: z.string().optional().describe("End date YYYY-MM-DD (defaults to today)"),
      content_type: z.enum(["ALL", "SHORTS", "VIDEO_ON_DEMAND"]).default("ALL"),
    },
    async ({ start_date, end_date, content_type }) => {
      const start = start_date || getPastDateUTC(14);
      const end = end_date || formatDateUTC(new Date());
      const filterParam = content_type !== "ALL" ? `&filters=creatorContentType==${content_type}` : "";

      let report = await ytFetch(
        `/reports?ids=channel==MINE&startDate=${start}&endDate=${end}&dimensions=day&sort=day&metrics=views,engagedViews,estimatedMinutesWatched,averageViewDuration,subscribersGained,subscribersLost${filterParam}`,
        {},
        true,
        YT_ANALYTICS_BASE
      );
      if (report?.error) {
        report = await ytFetch(
          `/reports?ids=channel==MINE&startDate=${start}&endDate=${end}&dimensions=day&sort=day&metrics=views,estimatedMinutesWatched,averageViewDuration,subscribersGained,subscribersLost${filterParam}`,
          {},
          true,
          YT_ANALYTICS_BASE
        );
      }
      if (report?.error) return ok(report);

      const daily = parseAnalyticsRows(report);
      return ok({ start_date: start, end_date: end, content_type, days_count: daily.length, daily });
    }
  );

  server.tool(
    "get_top_analytics_videos",
    "Rank top performing videos or Shorts by engaged views, retention duration, watch time, or subscriber gain",
    {
      start_date: z.string().optional().describe("Start date YYYY-MM-DD (defaults to 28 days ago)"),
      end_date: z.string().optional().describe("End date YYYY-MM-DD (defaults to today)"),
      max_results: z.number().min(1).max(50).default(15),
      sort_by: z
        .enum(["engagedViews", "views", "estimatedMinutesWatched", "averageViewDuration", "subscribersGained"])
        .default("engagedViews"),
      content_type: z.enum(["ALL", "SHORTS", "VIDEO_ON_DEMAND"]).default("ALL"),
    },
    async ({ start_date, end_date, max_results, sort_by, content_type }) => {
      const start = start_date || getPastDateUTC(28);
      const end = end_date || formatDateUTC(new Date());
      const filterParam = content_type !== "ALL" ? `&filters=creatorContentType==${content_type}` : "";

      let report = await ytFetch(
        `/reports?ids=channel==MINE&startDate=${start}&endDate=${end}&dimensions=video&metrics=views,engagedViews,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,likes,comments,shares,subscribersGained&sort=-${sort_by}&maxResults=${max_results}${filterParam}`,
        {},
        true,
        YT_ANALYTICS_BASE
      );
      if (report?.error) {
        const fallbackSort = sort_by === "engagedViews" ? "views" : sort_by;
        report = await ytFetch(
          `/reports?ids=channel==MINE&startDate=${start}&endDate=${end}&dimensions=video&metrics=views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,likes,comments,shares,subscribersGained&sort=-${fallbackSort}&maxResults=${max_results}${filterParam}`,
          {},
          true,
          YT_ANALYTICS_BASE
        );
      }
      if (report?.error) return ok(report);

      const rows = parseAnalyticsRows(report);
      const ids = rows.map((r) => r.video).filter(Boolean);
      const metaMap = {};
      if (ids.length > 0) {
        const metaRes = await ytFetch(`/videos?part=snippet,contentDetails&id=${ids.join(",")}`);
        for (const item of metaRes?.items || []) {
          metaMap[item.id] = {
            title: item.snippet?.title,
            published_at: item.snippet?.publishedAt,
            duration: item.contentDetails?.duration,
          };
        }
      }

      const videos = rows.map((r, idx) => ({
        rank: idx + 1,
        video_id: r.video,
        title: metaMap[r.video]?.title || "",
        published_at: metaMap[r.video]?.published_at || null,
        duration: metaMap[r.video]?.duration || null,
        ...r,
      }));

      return ok({ start_date: start, end_date: end, content_type, sort_by, videos });
    }
  );

  server.tool(
    "get_traffic_and_audience_sources",
    "Break down where viewers discover your videos (Shorts Feed, Search, Browse) and subscriber vs non-subscriber share",
    {
      start_date: z.string().optional().describe("Start date YYYY-MM-DD (defaults to 28 days ago)"),
      end_date: z.string().optional().describe("End date YYYY-MM-DD (defaults to today)"),
      content_type: z.enum(["ALL", "SHORTS", "VIDEO_ON_DEMAND"]).default("ALL"),
    },
    async ({ start_date, end_date, content_type }) => {
      const start = start_date || getPastDateUTC(28);
      const end = end_date || formatDateUTC(new Date());
      const filterParam = content_type !== "ALL" ? `&filters=creatorContentType==${content_type}` : "";

      const [trafficReport, subReport] = await Promise.all([
        ytFetch(
          `/reports?ids=channel==MINE&startDate=${start}&endDate=${end}&dimensions=insightTrafficSourceType&metrics=views,estimatedMinutesWatched&sort=-views${filterParam}`,
          {},
          true,
          YT_ANALYTICS_BASE
        ),
        ytFetch(
          `/reports?ids=channel==MINE&startDate=${start}&endDate=${end}&dimensions=subscribedStatus&metrics=views,estimatedMinutesWatched&sort=-views${filterParam}`,
          {},
          true,
          YT_ANALYTICS_BASE
        ),
      ]);

      const trafficRows = parseAnalyticsRows(trafficReport);
      const totalTrafficViews = trafficRows.reduce((sum, r) => sum + Number(r.views || 0), 0);
      const traffic_sources = trafficRows.map((r) => ({
        source: r.insightTrafficSourceType,
        views: Number(r.views || 0),
        watch_minutes: Number(r.estimatedMinutesWatched || 0),
        share_percent: totalTrafficViews > 0 ? Number(((Number(r.views || 0) / totalTrafficViews) * 100).toFixed(2)) : 0,
      }));

      const subRows = parseAnalyticsRows(subReport);
      const totalSubViews = subRows.reduce((sum, r) => sum + Number(r.views || 0), 0);
      const audience_subscription_split = subRows.map((r) => ({
        status: r.subscribedStatus,
        views: Number(r.views || 0),
        watch_minutes: Number(r.estimatedMinutesWatched || 0),
        share_percent: totalSubViews > 0 ? Number(((Number(r.views || 0) / totalSubViews) * 100).toFixed(2)) : 0,
      }));

      return ok({ start_date: start, end_date: end, content_type, traffic_sources, audience_subscription_split });
    }
  );

  server.tool(
    "check_channel_standing",
    "Check channel eligibility standing, long uploads status, linked status, and monetization flags",
    {},
    async () => {
      const data = await ytFetch("/channels?part=snippet,statistics,status,contentDetails&mine=true");
      const ch = data?.items?.[0];
      if (!ch) return ok(data);
      return ok({
        channel_id: ch.id,
        title: ch.snippet?.title?.trim() || "",
        custom_url: ch.snippet?.customUrl || null,
        country: ch.snippet?.country || null,
        published_at: ch.snippet?.publishedAt || null,
        privacy_status: ch.status?.privacyStatus || null,
        is_linked: Boolean(ch.status?.isLinked),
        long_uploads_status: ch.status?.longUploadsStatus || null,
        made_for_kids: Boolean(ch.status?.madeForKids ?? ch.status?.selfDeclaredMadeForKids),
        is_channel_monetization_enabled: Boolean(ch.status?.isChannelMonetizationEnabled),
        statistics: ch.statistics || {},
        uploads_playlist_id: ch.contentDetails?.relatedPlaylists?.uploads || null,
      });
    }
  );

  server.tool(
    "bulk_get_video_stats",
    "Fetch live views, likes, comments, duration, and status for multiple videos in a single batch call (or latest channel uploads automatically)",
    {
      video_ids: z.array(z.string()).max(50).optional().describe("Optional list of Video IDs or URLs (if omitted, fetches latest channel uploads)"),
      max_results: z.number().min(1).max(50).default(25),
    },
    async ({ video_ids, max_results }) => {
      let ids = [];
      if (video_ids && video_ids.length > 0) {
        ids = video_ids.map((v) => extractVideoId(v) || v.trim()).filter(Boolean);
      } else {
        const chData = await ytFetch("/channels?part=contentDetails&mine=true");
        const uploadsId = chData?.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
        if (!uploadsId) return ok({ error: "Could not locate channel uploads playlist.", details: chData });
        const plData = await ytFetch(`/playlistItems?part=contentDetails&playlistId=${uploadsId}&maxResults=${max_results}`);
        ids = (plData?.items || []).map((item) => item.contentDetails?.videoId).filter(Boolean);
      }

      if (ids.length === 0) return ok({ count: 0, videos: [] });

      const vData = await ytFetch(`/videos?part=snippet,statistics,contentDetails,status&id=${ids.join(",")}`);
      const videos = (vData?.items || []).map((v) => ({
        video_id: v.id,
        title: v.snippet?.title,
        published_at: v.snippet?.publishedAt,
        duration: v.contentDetails?.duration,
        privacy_status: v.status?.privacyStatus,
        views: Number(v.statistics?.viewCount || 0),
        likes: Number(v.statistics?.likeCount || 0),
        comments: Number(v.statistics?.commentCount || 0),
        url: `https://youtube.com/watch?v=${v.id}`,
      }));

      return ok({ count: videos.length, videos });
    }
  );

  return server;
}
