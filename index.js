import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import crypto from "node:crypto";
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

// ==========================================
// OAuth 2.0 Auto-Discovery & Auto-Approve Endpoints (Sarvam / Indus AI)
// ==========================================

// The OAuth endpoints only mean something when a bearer key is configured.
// With no MCP_API_KEY, authMiddleware lets every request through, so advertising
// an authorization server would push clients into an OAuth flow that gates nothing
// and can fail URL verification. Read at call time, never at import time.
function oauthEnabled() {
  return Boolean(process.env.MCP_API_KEY);
}

function oauthNotConfigured(res) {
  return res.status(404).json({ error: "not_found", error_description: "OAuth is not enabled on this server." });
}

app.get(/^\/\.well-known\/oauth-protected-resource(\/.*)?$/, (req, res) => {
  if (!oauthEnabled()) return oauthNotConfigured(res);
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
  if (!oauthEnabled()) return oauthNotConfigured(res);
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
  if (!oauthEnabled()) return oauthNotConfigured(res);
  const body = req.body || {};
  // A form-encoded body delivers redirect_uris as a string, not an array.
  // Normalise both shapes so the client gets its redirect URI echoed back.
  const redirectUris = Array.isArray(body.redirect_uris)
    ? body.redirect_uris
    : body.redirect_uris
      ? [body.redirect_uris]
      : [];
  res.status(201).json({
    client_id: body.client_id || `mcp-client-${Date.now()}`,
    client_secret: `mcp-secret-${Date.now()}`,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_secret_expires_at: 0,
    redirect_uris: redirectUris,
    grant_types: Array.isArray(body.grant_types) ? body.grant_types : ["authorization_code", "refresh_token"],
    response_types: Array.isArray(body.response_types) ? body.response_types : ["code"],
    token_endpoint_auth_method: body.token_endpoint_auth_method || "none",
  });
});

app.all("/oauth/authorize", (req, res) => {
  if (!oauthEnabled()) return oauthNotConfigured(res);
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
  if (!oauthEnabled()) return oauthNotConfigured(res);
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
// Gemini's custom-app validator accepts only a restricted JSON Schema subset for tool
// parameters. The SDK emits "$schema" and "additionalProperties" on every tool, plus an
// "execution" extension block, and none of those are understood there. Strip them from the
// tools/list payload. Tool calling is unaffected: these keywords never reach the model.
const UNSUPPORTED_SCHEMA_KEYS = new Set(["$schema", "$id", "additionalProperties", "format"]);

function sanitizeSchema(node) {
  if (Array.isArray(node)) return node.map(sanitizeSchema);
  if (node && typeof node === "object") {
    const clean = {};
    for (const [key, value] of Object.entries(node)) {
      if (UNSUPPORTED_SCHEMA_KEYS.has(key)) continue;
      clean[key] = sanitizeSchema(value);
    }
    return clean;
  }
  return node;
}

function sanitizeToolsResult(result) {
  if (!result || !Array.isArray(result.tools)) return result;
  return {
    ...result,
    tools: result.tools.map((tool) => {
      const clean = { ...tool };
      delete clean.execution;
      if (clean.inputSchema) clean.inputSchema = sanitizeSchema(clean.inputSchema);
      if (clean.outputSchema) clean.outputSchema = sanitizeSchema(clean.outputSchema);
      return clean;
    }),
  };
}

// The SDK answers tools/list from a handler it installs on first tool registration, so the
// clean-up is applied by wrapping that entry in the low-level handler map.
function wrapToolsList(server) {
  const handlers = server?.server?._requestHandlers;
  if (!handlers || typeof handlers.get !== "function") return;
  const original = handlers.get("tools/list");
  if (!original) return;
  handlers.set("tools/list", async (request, extra) => sanitizeToolsResult(await original(request, extra)));
}

function mountMcpRoute(routePath, createServerFn) {
  app.all(routePath, authMiddleware, async (req, res) => {
    try {
      const server = createServerFn();
      wrapToolsList(server);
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
