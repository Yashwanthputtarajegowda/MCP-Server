import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

const GH_BASE = "https://api.github.com";

function ghHeaders(extra = {}) {
  const token = process.env.GITHUB_TOKEN;
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "Sankalp-MCP-Server",
    "X-GitHub-Api-Version": "2022-11-28",
    ...extra,
  };
}

async function ghFetch(path, options = {}) {
  if (!process.env.GITHUB_TOKEN) {
    throw new Error("Missing GITHUB_TOKEN in environment variables.");
  }
  const res = await fetch(`${GH_BASE}${path}`, {
    ...options,
    headers: ghHeaders(options.headers || {}),
  });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : { status: res.status };
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    throw new Error(`GitHub API ${res.status}: ${JSON.stringify(data)}`);
  }
  return data;
}

const ok = (data) => ({
  content: [{ type: "text", text: typeof data === "string" ? data : JSON.stringify(data, null, 2) }],
});

export function createGithubServer() {
  const server = new McpServer({ name: "github-mcp", version: "3.0.0" });

  // --- Repositories & Branches ---
  server.tool("list_repos", "List all repositories for the authenticated user", {
    per_page: z.number().min(1).max(100).default(30),
  }, async ({ per_page }) => {
    const data = await ghFetch(`/user/repos?per_page=${per_page}&sort=updated`);
    return ok(data.map((r) => ({
      full_name: r.full_name,
      owner: r.owner?.login,
      repo: r.name,
      private: r.private,
      default_branch: r.default_branch,
      permissions: r.permissions,
      url: r.html_url,
    })));
  });

  server.tool("create_repo", "Create a new GitHub repository", {
    name: z.string(),
    description: z.string().optional(),
    private_repo: z.boolean().default(false),
    auto_init: z.boolean().default(true),
  }, async ({ name, description, private_repo, auto_init }) => ok(await ghFetch("/user/repos", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, description, private: private_repo, auto_init }),
  })));

  server.tool("list_branches", "List all branches in a repository", {
    owner: z.string(),
    repo: z.string(),
  }, async ({ owner, repo }) => ok(await ghFetch(`/repos/${owner}/${repo}/branches`)));

  server.tool("create_branch", "Create a new branch from an existing branch", {
    owner: z.string(),
    repo: z.string(),
    from_branch: z.string(),
    new_branch: z.string(),
  }, async ({ owner, repo, from_branch, new_branch }) => {
    const ref = await ghFetch(`/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(from_branch)}`);
    return ok(await ghFetch(`/repos/${owner}/${repo}/git/refs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref: `refs/heads/${new_branch}`, sha: ref.object.sha }),
    }));
  });

  server.tool("delete_branch", "Delete a branch from a repository", {
    owner: z.string(),
    repo: z.string(),
    branch: z.string(),
  }, async ({ owner, repo, branch }) => ok(await ghFetch(`/repos/${owner}/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, {
    method: "DELETE",
  })));

  server.tool("compare_branches", "Compare two branches or commits", {
    owner: z.string(),
    repo: z.string(),
    base: z.string(),
    head: z.string(),
  }, async ({ owner, repo, base, head }) => ok(await ghFetch(`/repos/${owner}/${repo}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}`)));

  // --- Files, Code Search & Commits ---
  server.tool("list_files", "List files and folders inside a repository path", {
    owner: z.string(),
    repo: z.string(),
    path: z.string().default(""),
    branch: z.string().optional(),
  }, async ({ owner, repo, path, branch }) => {
    const q = branch ? `?ref=${encodeURIComponent(branch)}` : "";
    const data = await ghFetch(`/repos/${owner}/${repo}/contents/${path}${q}`);
    return ok(Array.isArray(data) ? data.map((f) => ({ name: f.name, path: f.path, type: f.type, sha: f.sha })) : data);
  });

  server.tool("read_file", "Read decoded text content of a specific file", {
    owner: z.string(),
    repo: z.string(),
    path: z.string(),
    branch: z.string().optional(),
  }, async ({ owner, repo, path, branch }) => {
    const q = branch ? `?ref=${encodeURIComponent(branch)}` : "";
    const data = await ghFetch(`/repos/${owner}/${repo}/contents/${path}${q}`);
    const decoded = data.content ? Buffer.from(data.content, "base64").toString("utf-8") : JSON.stringify(data);
    return ok({ path: data.path, sha: data.sha, content: decoded });
  });

  server.tool("push_file", "Create or update a file and commit it to a branch", {
    owner: z.string(),
    repo: z.string(),
    path: z.string(),
    content: z.string(),
    message: z.string(),
    branch: z.string().default("main"),
  }, async ({ owner, repo, path, content, message, branch }) => {
    let sha;
    try {
      const existing = await ghFetch(`/repos/${owner}/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}`);
      sha = existing.sha;
    } catch {}
    const res = await ghFetch(`/repos/${owner}/${repo}/contents/${path}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        content: Buffer.from(content, "utf-8").toString("base64"),
        branch,
        ...(sha ? { sha } : {}),
      }),
    });
    return ok({ status: "pushed", path, commit_sha: res.commit?.sha, url: res.content?.html_url });
  });

  server.tool("delete_file", "Delete a file from a repository and commit", {
    owner: z.string(),
    repo: z.string(),
    path: z.string(),
    message: z.string(),
    branch: z.string().default("main"),
  }, async ({ owner, repo, path, message, branch }) => {
    const existing = await ghFetch(`/repos/${owner}/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}`);
    return ok(await ghFetch(`/repos/${owner}/${repo}/contents/${path}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, sha: existing.sha, branch }),
    }));
  });

  server.tool("search_code", "Search code across repositories", {
    query: z.string(),
  }, async ({ query }) => ok(await ghFetch(`/search/code?q=${encodeURIComponent(query)}`)));

  server.tool("list_commits", "Fetch recent commits for a repository or branch", {
    owner: z.string(),
    repo: z.string(),
    branch: z.string().optional(),
    per_page: z.number().default(10),
  }, async ({ owner, repo, branch, per_page }) => {
    const shaParam = branch ? `&sha=${encodeURIComponent(branch)}` : "";
    const data = await ghFetch(`/repos/${owner}/${repo}/commits?per_page=${per_page}${shaParam}`);
    return ok(data.map((c) => ({ sha: c.sha, message: c.commit?.message, author: c.commit?.author?.name, date: c.commit?.author?.date })));
  });

  // --- Pull Requests & Issues ---
  server.tool("list_pull_requests", "List pull requests in a repository", {
    owner: z.string(),
    repo: z.string(),
    state: z.enum(["open", "closed", "all"]).default("open"),
  }, async ({ owner, repo, state }) => ok(await ghFetch(`/repos/${owner}/${repo}/pulls?state=${state}`)));

  server.tool("create_pull_request", "Create a new pull request", {
    owner: z.string(),
    repo: z.string(),
    title: z.string(),
    head: z.string(),
    base: z.string(),
    body: z.string().optional(),
  }, async ({ owner, repo, title, head, base, body }) => ok(await ghFetch(`/repos/${owner}/${repo}/pulls`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, head, base, body }),
  })));

  server.tool("merge_pull_request", "Merge an open pull request", {
    owner: z.string(),
    repo: z.string(),
    pull_number: z.number(),
    merge_method: z.enum(["merge", "squash", "rebase"]).default("merge"),
  }, async ({ owner, repo, pull_number, merge_method }) => ok(await ghFetch(`/repos/${owner}/${repo}/pulls/${pull_number}/merge`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ merge_method }),
  })));

  server.tool("list_issues", "List issues in a repository", {
    owner: z.string(),
    repo: z.string(),
    state: z.enum(["open", "closed", "all"]).default("open"),
  }, async ({ owner, repo, state }) => ok(await ghFetch(`/repos/${owner}/${repo}/issues?state=${state}`)));

  server.tool("get_issue_comments", "List all comments on a specific issue or pull request", {
    owner: z.string(),
    repo: z.string(),
    issue_number: z.number(),
  }, async ({ owner, repo, issue_number }) => ok(await ghFetch(`/repos/${owner}/${repo}/issues/${issue_number}/comments`)));

  server.tool("create_issue", "Create a new issue in a repository", {
    owner: z.string(),
    repo: z.string(),
    title: z.string(),
    body: z.string().optional(),
  }, async ({ owner, repo, title, body }) => ok(await ghFetch(`/repos/${owner}/${repo}/issues`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, body }),
  })));

  server.tool("comment_and_close_issue", "Comment on an issue and optionally close it", {
    owner: z.string(),
    repo: z.string(),
    issue_number: z.number(),
    comment: z.string().optional(),
    close: z.boolean().default(false),
  }, async ({ owner, repo, issue_number, comment, close }) => {
    if (comment) {
      await ghFetch(`/repos/${owner}/${repo}/issues/${issue_number}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: comment }),
      });
    }
    if (close) {
      await ghFetch(`/repos/${owner}/${repo}/issues/${issue_number}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ state: "closed" }),
      });
    }
    return ok({ issue_number, commented: Boolean(comment), closed: close });
  });

  // --- GitHub Actions, Secrets & Releases ---
  server.tool("list_repo_secrets", "List configured GitHub Actions secret names in a repository", {
    owner: z.string(),
    repo: z.string(),
  }, async ({ owner, repo }) => ok(await ghFetch(`/repos/${owner}/${repo}/actions/secrets`)));

  server.tool("list_workflows", "List GitHub Actions workflows in a repository", {
    owner: z.string(),
    repo: z.string(),
  }, async ({ owner, repo }) => ok(await ghFetch(`/repos/${owner}/${repo}/actions/workflows`)));

  server.tool("run_workflow", "Trigger a GitHub Actions workflow", {
    owner: z.string(),
    repo: z.string(),
    workflow_id: z.string(),
    ref: z.string().default("main"),
  }, async ({ owner, repo, workflow_id, ref }) => ok(await ghFetch(`/repos/${owner}/${repo}/actions/workflows/${workflow_id}/dispatches`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ref }),
  })));

  server.tool("get_workflow_runs", "Check recent GitHub Actions workflow runs", {
    owner: z.string(),
    repo: z.string(),
    per_page: z.number().default(10),
  }, async ({ owner, repo, per_page }) => ok(await ghFetch(`/repos/${owner}/${repo}/actions/runs?per_page=${per_page}`)));

  server.tool("get_workflow_logs", "Fetch jobs and step details for a workflow run ID", {
    owner: z.string(),
    repo: z.string(),
    run_id: z.number(),
  }, async ({ owner, repo, run_id }) => ok(await ghFetch(`/repos/${owner}/${repo}/actions/runs/${run_id}/jobs`)));

  server.tool("cancel_workflow_run", "Cancel an in-progress workflow run", {
    owner: z.string(),
    repo: z.string(),
    run_id: z.number(),
  }, async ({ owner, repo, run_id }) => ok(await ghFetch(`/repos/${owner}/${repo}/actions/runs/${run_id}/cancel`, { method: "POST" })));

  server.tool("rerun_failed_jobs", "Re-run failed jobs in a workflow run", {
    owner: z.string(),
    repo: z.string(),
    run_id: z.number(),
  }, async ({ owner, repo, run_id }) => ok(await ghFetch(`/repos/${owner}/${repo}/actions/runs/${run_id}/rerun-failed-jobs`, { method: "POST" })));

  server.tool("list_releases", "List published GitHub releases", {
    owner: z.string(),
    repo: z.string(),
  }, async ({ owner, repo }) => ok(await ghFetch(`/repos/${owner}/${repo}/releases`)));

  server.tool("create_release", "Create a new GitHub release", {
    owner: z.string(),
    repo: z.string(),
    tag_name: z.string(),
    name: z.string(),
    body: z.string().optional(),
    target_commitish: z.string().default("main"),
  }, async ({ owner, repo, tag_name, name, body, target_commitish }) => ok(await ghFetch(`/repos/${owner}/${repo}/releases`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tag_name, name, body, target_commitish }),
  })));

  server.tool("get_apk_downloads", "Fetch downloadable APK/ZIP assets from releases and Actions artifacts", {
    owner: z.string(),
    repo: z.string(),
  }, async ({ owner, repo }) => {
    const [releases, artifacts] = await Promise.all([
      ghFetch(`/repos/${owner}/${repo}/releases`),
      ghFetch(`/repos/${owner}/${repo}/actions/artifacts`),
    ]);
    return ok({
      release_assets: releases.flatMap((r) => r.assets || []),
      workflow_artifacts: artifacts.artifacts || [],
    });
  });

  return server;
}
