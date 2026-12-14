import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

import { createInstagramServer } from "./servers/instagram.js";
import { createYoutubeServer } from "./servers/youtube.js";
import { createTelegramServer } from "./servers/telegram.js";
import { createSarvamTelegramServer } from "./servers/sarvam/telegram.js";
import { createWhatsappServer } from "./servers/whatsapp.js";
import { createGithubServer } from "./servers/github.js";
import { createGcpServer } from "./servers/gcp.js";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));

// Ensure Accept header includes both application/json and text/event-stream for MCP SDK compatibility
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

// ==========================================
// 5 Auto-Approve OAuth Endpoints (for Sarvam / Indus AI)
// ==========================================

// 1. OAuth Protected Resource Metadata (RFC 9728)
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

// 2. OAuth Authorization Server Metadata (RFC 8414)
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

// 3. Dynamic Client Registration (RFC 7591)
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

// 4. Auto-Approve Authorization Endpoint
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

// 5. OAuth Token Endpoint
app.post("/oauth/token", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
  res.status(200).json({
    access_token: `mcp_auto_token_${Date.now()}`,
    token_type: "Bearer",
    expires_in: 86400,
    refresh_token: `mcp_auto_refresh_${Date.now()}`,
    scope: "mcp",
  });
});

// Optional Bearer Token authentication middleware
function authMiddleware(req, res, next) {
  const apiKey = process.env.MCP_API_KEY;
  if (!apiKey) return next();

  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : req.query.api_key;

  if (token !== apiKey) {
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
      sarvam_telegram: "/mcp/sarvam/telegram",
      whatsapp: "/mcp/whatsapp",
      github: "/mcp/github",
      gcp: "/mcp/gcp",
    },
  });
});

// Mount separate app MCP servers
mountMcpRoute("/mcp/instagram", createInstagramServer);
mountMcpRoute("/mcp/youtube", createYoutubeServer);
mountMcpRoute("/mcp/telegram", createTelegramServer);
mountMcpRoute("/mcp/sarvam/telegram", createSarvamTelegramServer);
mountMcpRoute("/mcp/whatsapp", createWhatsappServer);
mountMcpRoute("/mcp/github", createGithubServer);
mountMcpRoute("/mcp/gcp", createGcpServer);

app.listen(PORT, () => {
  console.log(`MCP Server running on port ${PORT}`);
});
