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
