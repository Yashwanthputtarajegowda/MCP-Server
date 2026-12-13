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

function extractUsername(input) {
  const trimmed = input.trim().replace(/\/+$/, "");
  const urlMatch = trimmed.match(/instagram\.com\/([A-Za-z0-9._]+)/);
  if (urlMatch) return urlMatch[1];
  return trimmed.startsWith("@") ? trimmed.slice(1) : trimmed;
}

async function waitForMediaContainer(containerId, token, maxAttempts = 15, delayMs = 3000) {
  for (let i = 0; i < maxAttempts; i++) {
    const res = await fetch(`${GRAPH_BASE}/${containerId}?fields=status_code,status&access_token=${token}`);
    const data = await res.json();
    if (data.status_code === "FINISHED") return data;
    if (data.status_code === "ERROR" || data.status_code === "EXPIRED") {
      throw new Error(`Media container processing failed: ${JSON.stringify(data)}`);
    }
    await new Promise((r) => setTimeout(r, delayMs));
  }
  throw new Error(`Media container ${containerId} timed out waiting for FINISHED status.`);
}

const ok = (data) => ({
  content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
});

export function createInstagramServer() {
  const server = new McpServer({ name: "instagram-mcp", version: "3.0.0" });

  // --- Account & Publishing Limits ---
  server.tool("list_connected_accounts", "List configured Instagram accounts and verify token validity", {}, async () => {
    const accounts = ["gowdruvlogs", "yashwanth_puttarajegowda"];
    const results = {};
    for (const acc of accounts) {
      const { igId, token } = getCredentials(acc);
      if (!igId || !token) {
        results[acc] = { configured: false };
        continue;
      }
      const res = await fetch(`${GRAPH_BASE}/${igId}?fields=id,username,name,followers_count,media_count&access_token=${token}`);
      results[acc] = await res.json();
    }
    return ok(results);
  });

  server.tool("get_profile_info", "Get profile details, bio, website, media count, and followers count", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
  }, async ({ account }) => {
    const { igId, token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${igId}?fields=id,username,name,biography,website,followers_count,follows_count,media_count,profile_picture_url&access_token=${token}`);
    return ok(await res.json());
  });

  server.tool("get_publishing_limit", "Check 24-hour API publishing quota usage and remaining posts", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
  }, async ({ account }) => {
    const { igId, token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${igId}/content_publishing_limit?fields=config,quota_usage&access_token=${token}`);
    return ok(await res.json());
  });

  server.tool("check_container_status", "Check upload/processing status of an Instagram media container ID", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    container_id: z.string(),
  }, async ({ account, container_id }) => {
    const { token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${container_id}?fields=id,status_code,status&access_token=${token}`);
    return ok(await res.json());
  });

  // --- Publishing (Photo, Reel with Polling + Cover + Collaborators, Carousel, Story) ---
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

  server.tool("list_active_stories", "List currently active 24-hour stories", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
  }, async ({ account }) => {
    const { igId, token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${igId}/stories?fields=id,media_type,media_url,timestamp&access_token=${token}`);
    return ok(await res.json());
  });

  // --- Media Management & Per-Post Insights ---
  server.tool("list_recent_media", "Fetch recent posts, reels, and carousels", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    limit: z.number().default(10),
  }, async ({ account, limit }) => {
    const { igId, token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${igId}/media?fields=id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count,is_comment_enabled&limit=${limit}&access_token=${token}`);
    return ok(await res.json());
  });

  server.tool("get_media_details", "Get full metadata for a specific post or reel ID", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    media_id: z.string(),
  }, async ({ account, media_id }) => {
    const { token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${media_id}?fields=id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count,is_comment_enabled&access_token=${token}`);
    return ok(await res.json());
  });

  server.tool("get_media_insights", "Get detailed analytics (reach, views/plays, saved, shares, likes, comments) for a specific post or reel", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    media_id: z.string(),
    metrics: z.string().default("reach,saved,shares,likes,comments,total_interactions"),
  }, async ({ account, media_id, metrics }) => {
    const { token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${media_id}/insights?metric=${encodeURIComponent(metrics)}&access_token=${token}`);
    return ok(await res.json());
  });

  server.tool("toggle_media_comments", "Enable or disable comments on a specific post or reel", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    media_id: z.string(),
    enabled: z.boolean().describe("true to allow comments, false to turn off comments"),
  }, async ({ account, media_id, enabled }) => {
    const { token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${media_id}?comment_enabled=${enabled}&access_token=${token}`, {
      method: "POST",
    });
    return ok(await res.json());
  });

  server.tool("delete_media", "Delete a published post or reel by Media ID", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    media_id: z.string(),
  }, async ({ account, media_id }) => {
    const { token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${media_id}?access_token=${token}`, { method: "DELETE" });
    return ok(await res.json());
  });

  // --- Comments, Replies & Comment-to-DM Automation ---
  server.tool("list_media_comments", "Fetch top-level comments AND inline replies on a specific post or reel", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    media_id: z.string(),
    limit: z.number().default(25),
  }, async ({ account, media_id, limit }) => {
    const { token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${media_id}/comments?fields=id,text,username,timestamp,like_count,hidden,replies{id,text,username,timestamp,like_count}&limit=${limit}&access_token=${token}`);
    return ok(await res.json());
  });

  server.tool("list_comment_replies", "Fetch all replies (including your own replies) under a specific parent comment ID", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    comment_id: z.string(),
  }, async ({ account, comment_id }) => {
    const { token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${comment_id}/replies?fields=id,text,username,timestamp,like_count,hidden&access_token=${token}`);
    return ok(await res.json());
  });

  server.tool("post_comment", "Post a new top-level comment on a post or reel", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    media_id: z.string(),
    message: z.string(),
  }, async ({ account, media_id, message }) => {
    const { token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${media_id}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, access_token: token }),
    });
    return ok(await res.json());
  });

  server.tool("reply_to_comment", "Reply directly to a specific comment ID", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    comment_id: z.string(),
    message: z.string(),
  }, async ({ account, comment_id, message }) => {
    const { token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${comment_id}/replies`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, access_token: token }),
    });
    return ok(await res.json());
  });

  server.tool("send_private_reply_to_comment", "Send a direct DM to a user who commented on your post/reel (Comment-to-DM automation)", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    comment_id: z.string().describe("Comment ID from list_media_comments"),
    message: z.string().describe("Direct message text to send privately to the commenter"),
  }, async ({ account, comment_id, message }) => {
    const { igId, token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${igId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        recipient: { comment_id },
        message: { text: message },
        access_token: token,
      }),
    });
    return ok(await res.json());
  });

  server.tool("hide_comment", "Hide or unhide a comment on a post", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    comment_id: z.string(),
    hide: z.boolean(),
  }, async ({ account, comment_id, hide }) => {
    const { token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${comment_id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hide, access_token: token }),
    });
    return ok(await res.json());
  });

  server.tool("delete_comment", "Permanently delete a comment by Comment ID", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    comment_id: z.string(),
  }, async ({ account, comment_id }) => {
    const { token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${comment_id}?access_token=${token}`, { method: "DELETE" });
    return ok(await res.json());
  });

  // --- Direct Messages (DMs) ---
  server.tool("list_dm_conversations", "List recent Instagram Direct Message conversations", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    limit: z.number().default(10),
  }, async ({ account, limit }) => {
    const { igId, token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${igId}/conversations?platform=instagram&fields=id,participants,messages.limit(5){id,message,from,created_time}&limit=${limit}&access_token=${token}`);
    return ok(await res.json());
  });

  server.tool("send_dm_reply", "Send a Direct Message reply to an Instagram user IGSID", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    recipient_id: z.string(),
    message: z.string(),
  }, async ({ account, recipient_id, message }) => {
    const { igId, token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${igId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ recipient: { id: recipient_id }, message: { text: message }, access_token: token }),
    });
    return ok(await res.json());
  });

  // --- Discovery, Hashtags, Tagged Media & Account Insights ---
  server.tool("lookup_instagram_user", "Look up any public Instagram Creator/Business profile by @username or profile URL", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    target_username_or_url: z.string().describe("Instagram @username or profile URL e.g. @gowdruvlogs"),
    media_limit: z.number().min(1).max(25).default(6),
  }, async ({ account, target_username_or_url, media_limit }) => {
    const { igId, token } = getCredentials(account);
    const target = extractUsername(target_username_or_url);
    const fields = `business_discovery.username(${target}){id,username,name,biography,website,followers_count,follows_count,media_count,profile_picture_url,media.limit(${media_limit}){id,caption,media_type,permalink,timestamp,like_count,comments_count}}`;
    const res = await fetch(`${GRAPH_BASE}/${igId}?fields=${encodeURIComponent(fields)}&access_token=${token}`);
    return ok(await res.json());
  });

  server.tool("list_tagged_media", "List posts and reels where your Instagram account was tagged", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    limit: z.number().default(15),
  }, async ({ account, limit }) => {
    const { igId, token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${igId}/tags?fields=id,caption,media_type,permalink,timestamp,username,like_count,comments_count&limit=${limit}&access_token=${token}`);
    return ok(await res.json());
  });

  server.tool("search_hashtag", "Search an Instagram hashtag to get its Hashtag ID and top/recent posts", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    hashtag: z.string().describe("Hashtag without # e.g. mandya or karnataka"),
    feed_type: z.enum(["top_media", "recent_media"]).default("top_media"),
    limit: z.number().min(1).max(25).default(10),
  }, async ({ account, hashtag, feed_type, limit }) => {
    const { igId, token } = getCredentials(account);
    const cleanTag = hashtag.replace(/^#/, "").trim();
    const searchRes = await fetch(`${GRAPH_BASE}/ig_hashtag_search?user_id=${igId}&q=${encodeURIComponent(cleanTag)}&access_token=${token}`);
    const searchData = await searchRes.json();
    const tagId = searchData?.data?.[0]?.id;
    if (!tagId) return ok(searchData);

    const mediaRes = await fetch(`${GRAPH_BASE}/${tagId}/${feed_type}?user_id=${igId}&fields=id,caption,media_type,permalink,timestamp,like_count,comments_count&limit=${limit}&access_token=${token}`);
    return ok({ hashtag: cleanTag, hashtag_id: tagId, posts: await mediaRes.json() });
  });

  server.tool("get_account_insights", "Get account-level analytics (reach, views, accounts engaged)", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    period: z.enum(["day", "week", "days_28"]).default("day"),
  }, async ({ account, period }) => {
    const { igId, token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${igId}/insights?metric=reach,profile_views,accounts_engaged&period=${period}&metric_type=total_value&access_token=${token}`);
    return ok(await res.json());
  });

  return server;
}
