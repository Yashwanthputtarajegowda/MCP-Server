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

const ok = (data) => ({
  content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
});

export function createInstagramServer() {
  const server = new McpServer({ name: "instagram-mcp", version: "2.0.0" });

  server.tool("list_connected_accounts", "List configured Instagram accounts and verify token validity", {}, async () => {
    const accounts = ["gowdruvlogs", "yashwanth_puttarajegowda"];
    const results = {};
    for (const acc of accounts) {
      const { igId, token } = getCredentials(acc);
      if (!igId || !token) {
        results[acc] = { configured: false };
        continue;
      }
      const res = await fetch(`${GRAPH_BASE}/${igId}?fields=id,username,name&access_token=${token}`);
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

  server.tool("publish_photo_post", "Publish a single image post to Instagram feed", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    image_url: z.string().url(),
    caption: z.string().optional().default(""),
  }, async ({ account, image_url, caption }) => {
    const { igId, token } = getCredentials(account);
    const cRes = await fetch(`${GRAPH_BASE}/${igId}/media`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image_url, caption, access_token: token }),
    });
    const cData = await cRes.json();
    if (!cData.id) return ok(cData);
    const pRes = await fetch(`${GRAPH_BASE}/${igId}/media_publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ creation_id: cData.id, access_token: token }),
    });
    return ok(await pRes.json());
  });

  server.tool("publish_reel", "Publish an Instagram Reel using a public HTTPS MP4 video URL", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    video_url: z.string().url(),
    caption: z.string().optional().default(""),
    share_to_feed: z.boolean().default(true),
  }, async ({ account, video_url, caption, share_to_feed }) => {
    const { igId, token } = getCredentials(account);
    const cRes = await fetch(`${GRAPH_BASE}/${igId}/media`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ media_type: "REELS", video_url, caption, share_to_feed, access_token: token }),
    });
    const cData = await cRes.json();
    if (!cData.id) return ok(cData);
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
  }, async ({ account, image_urls, caption }) => {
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
      body: JSON.stringify({ media_type: "CAROUSEL", children: childIds, caption, access_token: token }),
    });
    const cData = await cRes.json();
    if (!cData.id) return ok(cData);
    const pRes = await fetch(`${GRAPH_BASE}/${igId}/media_publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ creation_id: cData.id, access_token: token }),
    });
    return ok(await pRes.json());
  });

  server.tool("publish_story", "Publish a 24-hour Instagram Story (IMAGE or VIDEO)", {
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

  server.tool("list_recent_media", "Fetch recent posts, reels, and carousels", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    limit: z.number().default(10),
  }, async ({ account, limit }) => {
    const { igId, token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${igId}/media?fields=id,caption,media_type,media_url,permalink,timestamp,like_count,comments_count&limit=${limit}&access_token=${token}`);
    return ok(await res.json());
  });

  server.tool("get_media_details", "Get full metadata for a specific post or reel ID", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    media_id: z.string(),
  }, async ({ account, media_id }) => {
    const { token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${media_id}?fields=id,caption,media_type,media_url,permalink,timestamp,like_count,comments_count&access_token=${token}`);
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

  server.tool("list_media_comments", "Fetch comments on a specific post or reel", {
    account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs"),
    media_id: z.string(),
  }, async ({ account, media_id }) => {
    const { token } = getCredentials(account);
    const res = await fetch(`${GRAPH_BASE}/${media_id}/comments?fields=id,text,username,timestamp,like_count&access_token=${token}`);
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
