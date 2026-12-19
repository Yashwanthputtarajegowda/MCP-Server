import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import crypto from "node:crypto";
import AdmZip from "adm-zip";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

import { createInstagramServer } from "./servers/instagram.js";
import { createYoutubeServer } from "./servers/youtube.js";
import { createTelegramServer } from "./servers/telegram.js";
import { createWhatsappServer } from "./servers/whatsapp.js";
import { createGithubServer } from "./servers/github.js";
import { createGcpServer } from "./servers/gcp.js";
import { createGeminiServer } from "./servers/gemini.js";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));

// Normalize Accept header so strict MCP SDK StreamableHTTP accepts clients like Sarvam AI
app.use((req, res, next) => {
  if (req.path.startsWith("/mcp/")) {
    const accept = req.headers.accept || "";
    if (!accept.includes("application/json") || !accept.includes("text/event-stream")) {
      req.headers.accept = "application/json, text/event-stream";
    }
  }
  next();
});

function getBaseUrl(req) {
  const proto = (req.headers["x-forwarded-proto"] || req.protocol || "https").split(",")[0].trim();
  const host = (req.headers["x-forwarded-host"] || req.get("host") || "localhost:3000").split(",")[0].trim();
  return `${proto}://${host}`;
}

function createOAuthAccessToken(apiKey) {
  if (!apiKey) return `mcp_auto_token_${Date.now()}`;
  const sig = crypto.createHmac("sha256", apiKey).update("sarvam-mcp-oauth").digest("hex");
  return `mcp_oauth_${sig}`;
}

function createApkDownloadSignature(owner, repo, type, itemId) {
  const secret = process.env.MCP_API_KEY || process.env.GITHUB_TOKEN || "sankalp-apk-proxy";
  return crypto
    .createHmac("sha256", secret)
    .update(`apk:${owner}/${repo}:${type}:${itemId}`)
    .digest("hex")
    .slice(0, 32);
}

// ==========================================
// Direct APK Download & ZIP Extractor Endpoint
// ==========================================
app.get("/download/apk/:owner/:repo/:type/:itemId", async (req, res) => {
  const { owner, repo, type, itemId } = req.params;
  const { sig, filename } = req.query;

  const expectedSig = createApkDownloadSignature(owner, repo, type, itemId);
  if (!sig || sig !== expectedSig) {
    return res.status(401).json({ error: "Invalid or missing download signature." });
  }

  const ghToken = process.env.GITHUB_TOKEN;
  if (!ghToken) {
    return res.status(500).json({ error: "Missing GITHUB_TOKEN on server." });
  }

  const safeOwner = encodeURIComponent(owner);
  const safeRepo = encodeURIComponent(repo);
  const safeId = encodeURIComponent(itemId);

  try {
    let downloadUrl;
    const headers = {
      Authorization: `Bearer ${ghToken}`,
      "User-Agent": "Sankalp-MCP-Server",
      "X-GitHub-Api-Version": "2022-11-28",
    };

    if (type === "artifact") {
      downloadUrl = `https://api.github.com/repos/${safeOwner}/${safeRepo}/actions/artifacts/${safeId}/zip`;
    } else if (type === "release_asset") {
      downloadUrl = `https://api.github.com/repos/${safeOwner}/${safeRepo}/releases/assets/${safeId}`;
      headers.Accept = "application/octet-stream";
    } else {
      return res.status(400).json({ error: "Invalid download type. Use 'artifact' or 'release_asset'." });
    }

    const ghRes = await fetch(downloadUrl, { headers, redirect: "follow" });
    if (!ghRes.ok) {
      const errText = await ghRes.text();
      return res.status(ghRes.status).json({ error: `GitHub fetch failed (${ghRes.status})`, details: errText });
    }

    const rawBuffer = Buffer.from(await ghRes.arrayBuffer());
    const requestedName = typeof filename === "string" && filename.trim() ? filename.trim() : `${repo}-debug.apk`;

    // If ZIP archive (standard for GitHub Actions artifacts), extract the .apk inside directly
    const isZip = rawBuffer.length >= 4 && rawBuffer[0] === 0x50 && rawBuffer[1] === 0x4b;
    if (isZip) {
      const zip = new AdmZip(rawBuffer);
      const entries = zip.getEntries().filter((e) => !e.isDirectory);
      const apkEntry =
        entries.find((e) => e.entryName.toLowerCase().endsWith(".apk") && e.entryName.toLowerCase().includes("debug")) ||
        entries.find((e) => e.entryName.toLowerCase().endsWith(".apk"));

      if (apkEntry) {
        const apkBuffer = apkEntry.getData();
        const apkName = apkEntry.entryName.split("/").pop() || requestedName;
        res.setHeader("Content-Type", "application/vnd.android.package-archive");
        res.setHeader("Content-Disposition", `attachment; filename="${apkName.replace(/"/g, "")}"`);
        res.setHeader("Content-Length", apkBuffer.length);
        return res.status(200).send(apkBuffer);
      }

      // Fallback: stream original ZIP if no .apk inside
      const zipName = requestedName.endsWith(".zip") ? requestedName : `${requestedName}.zip`;
      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", `attachment; filename="${zipName.replace(/"/g, "")}"`);
      res.setHeader("Content-Length", rawBuffer.length);
      return res.status(200).send(rawBuffer);
    }

    // Direct binary asset (e.g. .apk from GitHub Release)
    res.setHeader("Content-Type", "application/vnd.android.package-archive");
    res.setHeader("Content-Disposition", `attachment; filename="${requestedName.replace(/"/g, "")}"`);
    res.setHeader("Content-Length", rawBuffer.length);
    return res.status(200).send(rawBuffer);
  } catch (err) {
    console.error("APK download proxy error:", err);
    return res.status(500).json({ error: err.message || "Failed to extract or stream APK." });
  }
});

// ==========================================
// OAuth 2.0 Auto-Discovery & Auto-Approve Endpoints (Sarvam / Indus AI)
// ==========================================

app.get(/^\/\.well-known\/oauth-protected-resource(\/.*)?$/, (req, res) => {
  const baseUrl = getBaseUrl(req);
  const subPath = req.path.replace(/^\/\.well-known\/oauth-protected-resource/, "");
  const resource = subPath ? `${baseUrl}${subPath}` : baseUrl;

  res.status(200).json({
    resource,
    authorization_servers: [baseUrl],
    bearer_methods_supported: ["header"],
    scopes_supported: ["mcp"],
  });
});

app.get(/^\/\.well-known\/oauth-authorization-server(\/.*)?$/, (req, res) => {
  const baseUrl = getBaseUrl(req);
  res.status(200).json({
    issuer: baseUrl,
    authorization_endpoint: `${baseUrl}/oauth/authorize`,
    token_endpoint: `${baseUrl}/oauth/token`,
    registration_endpoint: `${baseUrl}/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256", "plain"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    scopes_supported: ["mcp"],
  });
});

app.post("/oauth/register", (req, res) => {
  const body = req.body || {};
  res.status(201).json({
    client_id: body.client_id || `mcp-client-${Date.now()}`,
    client_secret: `mcp-secret-${Date.now()}`,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_secret_expires_at: 0,
    redirect_uris: Array.isArray(body.redirect_uris) ? body.redirect_uris : [],
    grant_types: Array.isArray(body.grant_types) ? body.grant_types : ["authorization_code", "refresh_token"],
    response_types: Array.isArray(body.response_types) ? body.response_types : ["code"],
    token_endpoint_auth_method: body.token_endpoint_auth_method || "none",
  });
});

app.all("/oauth/authorize", (req, res) => {
  const params = { ...req.query, ...(req.body || {}) };
  const { redirect_uri, state } = params;

  if (!redirect_uri) {
    return res.status(400).json({
      error: "invalid_request",
      error_description: "Missing redirect_uri parameter",
    });
  }

  try {
    const redirectUrl = new URL(redirect_uri);
    redirectUrl.searchParams.set("code", `auto_approved_code_${Date.now()}`);
    if (state) {
      redirectUrl.searchParams.set("state", state);
    }
    return res.redirect(302, redirectUrl.toString());
  } catch {
    return res.status(400).json({
      error: "invalid_request",
      error_description: "Invalid redirect_uri",
    });
  }
});

app.post("/oauth/token", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
  const accessToken = createOAuthAccessToken(process.env.MCP_API_KEY);
  res.status(200).json({
    access_token: accessToken,
    token_type: "Bearer",
    expires_in: 86400,
    refresh_token: accessToken,
    scope: "mcp",
  });
});

// Bearer Token & OAuth-compatible authentication middleware
function authMiddleware(req, res, next) {
  const apiKey = process.env.MCP_API_KEY;
  if (!apiKey) return next();

  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : req.query.api_key;
  const expectedOAuthToken = createOAuthAccessToken(apiKey);

  if (token !== apiKey && token !== expectedOAuthToken) {
    const baseUrl = getBaseUrl(req);
    res.setHeader(
      "WWW-Authenticate",
      `Bearer realm="mcp", resource_metadata="${baseUrl}/.well-known/oauth-protected-resource${req.path}"`
    );
    return res.status(401).json({
      jsonrpc: "2.0",
      error: { code: -32001, message: "Unauthorized: Invalid or missing MCP_API_KEY" },
      id: null,
    });
  }
  next();
}

// Helper to mount each separate MCP server cleanly in stateless Streamable HTTP mode
function mountMcpRoute(routePath, createServerFn) {
  app.all(routePath, authMiddleware, async (req, res) => {
    try {
      const server = createServerFn();
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
      });

      res.on("close", () => {
        transport.close();
        server.close();
      });

      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      console.error(`Error in ${routePath}:`, error);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: error.message || "Internal server error" },
          id: null,
        });
      }
    }
  });
}

// UptimeRobot Health Check Endpoint (keeps Render Free instance awake)
app.get("/health", (req, res) => {
  res.status(200).json({
    status: "ok",
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
});

// Root Overview Endpoint
app.get("/", (req, res) => {
  res.json({
    name: "Modular Multi-App MCP Server",
    status: "running",
    health_check: "/health",
    endpoints: {
      instagram: "/mcp/instagram",
      youtube: "/mcp/youtube",
      telegram: "/mcp/telegram",
      whatsapp: "/mcp/whatsapp",
      github: "/mcp/github",
      gcp: "/mcp/gcp",
      gemini: "/mcp/gemini",
      apk_download_proxy: "/download/apk/:owner/:repo/:type/:itemId",
    },
  });
});

// Mount separate app MCP servers
mountMcpRoute("/mcp/instagram", createInstagramServer);
mountMcpRoute("/mcp/youtube", createYoutubeServer);
mountMcpRoute("/mcp/telegram", createTelegramServer);
mountMcpRoute("/mcp/whatsapp", createWhatsappServer);
mountMcpRoute("/mcp/github", createGithubServer);
mountMcpRoute("/mcp/gcp", createGcpServer);
mountMcpRoute("/mcp/gemini", createGeminiServer);

app.listen(PORT, () => {
  console.log(`MCP Server running on port ${PORT}`);
});
