import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

const GH_BASE = "https://api.github.com";

function ghHeaders() {
  const token = process.env.GITHUB_TOKEN;
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "Sankalp-MCP-Server",
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

export function createGithubServer() {
  const server = new McpServer({
    name: "github-mcp",
    version: "1.0.0",
  });

  server.tool(
    "list_repos",
    "List GitHub repositories for the authenticated account",
    {
      per_page: z.number().min(1).max(100).default(30),
    },
    async ({ per_page }) => {
      if (!process.env.GITHUB_TOKEN) {
        return { content: [{ type: "text", text: "Missing GITHUB_TOKEN in environment variables." }] };
      }

      const res = await fetch(`${GH_BASE}/user/repos?per_page=${per_page}&sort=updated`, {
        headers: ghHeaders(),
      });
      const data = await res.json();
      if (!res.ok) {
        return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
      }

      const summary = data.map((r) => ({
        full_name: r.full_name,
        private: r.private,
        default_branch: r.default_branch,
        url: r.html_url,
      }));
      return { content: [{ type: "text", text: JSON.stringify(summary, null, 2) }] };
    }
  );

  server.tool(
    "read_file",
    "Read decoded text content of a file in a GitHub repository",
    {
      owner: z.string(),
      repo: z.string(),
      path: z.string(),
      branch: z.string().optional(),
    },
    async ({ owner, repo, path, branch }) => {
      if (!process.env.GITHUB_TOKEN) {
        return { content: [{ type: "text", text: "Missing GITHUB_TOKEN in environment variables." }] };
      }

      const refQuery = branch ? `?ref=${encodeURIComponent(branch)}` : "";
      const res = await fetch(`${GH_BASE}/repos/${owner}/${repo}/contents/${path}${refQuery}`, {
        headers: ghHeaders(),
      });
      const data = await res.json();
      if (!res.ok) {
        return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
      }

      const decoded = data.content
        ? Buffer.from(data.content, "base64").toString("utf-8")
        : JSON.stringify(data, null, 2);
      return { content: [{ type: "text", text: decoded }] };
    }
  );

  server.tool(
    "push_file",
    "Create or update a file in a GitHub repository",
    {
      owner: z.string(),
      repo: z.string(),
      path: z.string(),
      content: z.string(),
      message: z.string(),
      branch: z.string().default("main"),
    },
    async ({ owner, repo, path, content, message, branch }) => {
      if (!process.env.GITHUB_TOKEN) {
        return { content: [{ type: "text", text: "Missing GITHUB_TOKEN in environment variables." }] };
      }

      let sha;
      const checkRes = await fetch(
        `${GH_BASE}/repos/${owner}/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}`,
        { headers: ghHeaders() }
      );
      if (checkRes.ok) {
        const existing = await checkRes.json();
        sha = existing.sha;
      }

      const res = await fetch(`${GH_BASE}/repos/${owner}/${repo}/contents/${path}`, {
        method: "PUT",
        headers: { ...ghHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          content: Buffer.from(content, "utf-8").toString("base64"),
          branch,
          ...(sha ? { sha } : {}),
        }),
      });
      const data = await res.json();
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    }
  );

  return server;
}
