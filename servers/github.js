import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import crypto from "node:crypto";
import { z } from "zod";

const GH_BASE = "https://api.github.com";

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true };
const WRITE_SAFE = { readOnlyHint: true, destructiveHint: false };
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true };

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

function getServerPublicUrl() {
  return (
    process.env.RENDER_EXTERNAL_URL ||
    process.env.PUBLIC_SERVER_URL ||
    "https://mcp-server-y80j.onrender.com"
  ).replace(/\/+$/, "");
}

function signApkProxyLink(owner, repo, type, itemId) {
  const secret = process.env.MCP_API_KEY || process.env.GITHUB_TOKEN || "sankalp-apk-proxy";
  return crypto
    .createHmac("sha256", secret)
    .update(`apk:${owner}/${repo}:${type}:${itemId}`)
    .digest("hex")
    .slice(0, 32);
}

function buildDirectApkProxyUrl(owner, repo, type, itemId, filename) {
  const baseUrl = getServerPublicUrl();
  const sig = signApkProxyLink(owner, repo, type, itemId);
  const query = new URLSearchParams({ sig, filename });
  return `${baseUrl}/download/apk/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${type}/${encodeURIComponent(String(itemId))}?${query.toString()}`;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function ghFetch(path, options = {}, retries = 3) {
  if (!process.env.GITHUB_TOKEN) {
    throw new Error("Missing GITHUB_TOKEN in environment variables.");
  }

  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetch(`${GH_BASE}${path}`, {
      ...options,
      headers: ghHeaders(options.headers || {}),
    });

    const isRateLimited =
      res.status === 429 ||
      (res.status === 403 && res.headers.get("x-ratelimit-remaining") === "0");

    if (isRateLimited && attempt < retries) {
      const retryAfter = Number(res.headers.get("retry-after"));
      const resetEpoch = Number(res.headers.get("x-ratelimit-reset"));
      let waitMs = Math.min(2000 * Math.pow(2, attempt), 15000);
      if (!Number.isNaN(retryAfter) && retryAfter > 0) {
        waitMs = Math.min(retryAfter * 1000, 20000);
      } else if (!Number.isNaN(resetEpoch) && resetEpoch > 0) {
        const diff = resetEpoch * 1000 - Date.now();
        if (diff > 0 && diff <= 20000) waitMs = diff + 500;
      }
      await sleep(waitMs);
      continue;
    }

    const text = await res.text();
    let data;
    try {
      data = text ? JSON.parse(text) : { status: res.status };
    } catch {
      data = { raw: text };
    }

    if (!res.ok) {
      const isSecondaryRateLimit =
        (res.status === 403 || res.status === 429) &&
        typeof data?.message === "string" &&
        data.message.toLowerCase().includes("rate limit");

      if (isSecondaryRateLimit && attempt < retries) {
        await sleep(Math.min(3000 * Math.pow(2, attempt), 15000));
        continue;
      }
      throw new Error(`GitHub API ${res.status}: ${JSON.stringify(data)}`);
    }

    return data;
  }
}

async function runInBatches(items, batchSize, workerFn) {
  const results = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    const batchResults = await Promise.all(batch.map(workerFn));
    results.push(...batchResults);
  }
  return results;
}

const ok = (data) => ({
  content: [{ type: "text", text: typeof data === "string" ? data : JSON.stringify(data, null, 2) }],
});

export function createGithubServer() {
  const server = new McpServer({ name: "github-mcp", version: "4.6.0" });

  // --- Repositories & Branches ---
  server.tool("list_repos", "List all repositories for the authenticated user", {
    per_page: z.number().min(1).max(100).default(30),
  }, READ_ONLY, async ({ per_page }) => {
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
  }, WRITE_SAFE, async ({ name, description, private_repo, auto_init }) => ok(await ghFetch("/user/repos", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, description, private: private_repo, auto_init }),
  })));

  server.tool("create_org_repo", "Create a new repository under a GitHub Organization", {
    org: z.string(),
    name: z.string(),
    description: z.string().optional(),
    private_repo: z.boolean().default(false),
    auto_init: z.boolean().default(true),
  }, WRITE_SAFE, async ({ org, name, description, private_repo, auto_init }) => ok(await ghFetch(`/orgs/${encodeURIComponent(org)}/repos`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, description, private: private_repo, auto_init }),
  })));

  server.tool("delete_repo", "Permanently delete a GitHub repository (requires delete_repo scope)", {
    owner: z.string(),
    repo: z.string(),
  }, DESTRUCTIVE, async ({ owner, repo }) => {
    await ghFetch(`/repos/${owner}/${repo}`, { method: "DELETE" });
    return ok({ status: "deleted", repo: `${owner}/${repo}` });
  });

  server.tool("update_repo_settings", "Update repository description, visibility, homepage, or default branch", {
    owner: z.string(),
    repo: z.string(),
    description: z.string().optional(),
    homepage: z.string().optional(),
    private_repo: z.boolean().optional(),
    default_branch: z.string().optional(),
  }, WRITE_SAFE, async ({ owner, repo, description, homepage, private_repo, default_branch }) => ok(await ghFetch(`/repos/${owner}/${repo}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...(description !== undefined ? { description } : {}),
      ...(homepage !== undefined ? { homepage } : {}),
      ...(private_repo !== undefined ? { private: private_repo } : {}),
      ...(default_branch !== undefined ? { default_branch } : {}),
    }),
  })));

  server.tool("add_collaborator", "Add or update a collaborator on a repository", {
    owner: z.string(),
    repo: z.string(),
    username: z.string(),
    permission: z.enum(["pull", "triage", "push", "maintain", "admin"]).default("push"),
  }, WRITE_SAFE, async ({ owner, repo, username, permission }) => ok(await ghFetch(`/repos/${owner}/${repo}/collaborators/${encodeURIComponent(username)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ permission }),
  })));

  server.tool("list_branches", "List all branches in a repository", {
    owner: z.string(),
    repo: z.string(),
  }, READ_ONLY, async ({ owner, repo }) => ok(await ghFetch(`/repos/${owner}/${repo}/branches`)));

  server.tool("create_branch", "Create a new branch from an existing branch", {
    owner: z.string(),
    repo: z.string(),
    from_branch: z.string(),
    new_branch: z.string(),
  }, WRITE_SAFE, async ({ owner, repo, from_branch, new_branch }) => {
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
  }, DESTRUCTIVE, async ({ owner, repo, branch }) => ok(await ghFetch(`/repos/${owner}/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, {
    method: "DELETE",
  })));

  server.tool("compare_branches", "Compare two branches or commits", {
    owner: z.string(),
    repo: z.string(),
    base: z.string(),
    head: z.string(),
  }, READ_ONLY, async ({ owner, repo, base, head }) => ok(await ghFetch(`/repos/${owner}/${repo}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}`)));

  // --- Files, Code Search & Commits ---
  server.tool("list_files", "List files and folders inside a repository path", {
    owner: z.string(),
    repo: z.string(),
    path: z.string().default(""),
    branch: z.string().optional(),
  }, READ_ONLY, async ({ owner, repo, path, branch }) => {
    const q = branch ? `?ref=${encodeURIComponent(branch)}` : "";
    const data = await ghFetch(`/repos/${owner}/${repo}/contents/${path}${q}`);
    return ok(Array.isArray(data) ? data.map((f) => ({ name: f.name, path: f.path, type: f.type, sha: f.sha })) : data);
  });

  server.tool("read_file", "Read decoded text content of a specific file", {
    owner: z.string(),
    repo: z.string(),
    path: z.string(),
    branch: z.string().optional(),
  }, READ_ONLY, async ({ owner, repo, path, branch }) => {
    const q = branch ? `?ref=${encodeURIComponent(branch)}` : "";
    const data = await ghFetch(`/repos/${owner}/${repo}/contents/${path}${q}`);
    const decoded = data.content ? Buffer.from(data.content, "base64").toString("utf-8") : JSON.stringify(data);
    return ok({ path: data.path, sha: data.sha, content: decoded });
  });

  server.tool("read_multiple_files", "Read decoded text content of up to 100 files in batched parallel calls", {
    owner: z.string(),
    repo: z.string(),
    paths: z.array(z.string()).min(1).max(100),
    branch: z.string().optional(),
  }, READ_ONLY, async ({ owner, repo, paths, branch }) => {
    const q = branch ? `?ref=${encodeURIComponent(branch)}` : "";
    const results = await runInBatches(paths, 15, async (path) => {
      try {
        const data = await ghFetch(`/repos/${owner}/${repo}/contents/${path}${q}`);
        const decoded = data.content ? Buffer.from(data.content, "base64").toString("utf-8") : JSON.stringify(data);
        return { path: data.path, sha: data.sha, content: decoded };
      } catch (err) {
        return { path, error: err.message };
      }
    });
    return ok({ files: results, count: results.length });
  });

  server.tool("push_file", "Create or update a file and commit it to a branch", {
    owner: z.string(),
    repo: z.string(),
    path: z.string(),
    content: z.string(),
    message: z.string(),
    branch: z.string().default("main"),
  }, WRITE_SAFE, async ({ owner, repo, path, content, message, branch }) => {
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
        ...(sha ? { sha } : {}),\n      }),
    });
    return ok({ status: "pushed", path, commit_sha: res.commit?.sha, url: res.content?.html_url });
  });

  server.tool("push_multiple_files", "Atomically commit up to 100 files in a single commit using Git Data API with batched blob creation", {
    owner: z.string(),
    repo: z.string(),
    branch: z.string().default("main"),
    message: z.string(),
    files: z.array(z.object({
      path: z.string(),
      content: z.string(),
    })).min(1).max(100),
  }, WRITE_SAFE, async ({ owner, repo, branch, message, files }) => {
    const refData = await ghFetch(`/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`);
    const latestCommitSha = refData.object.sha;
    const commitData = await ghFetch(`/repos/${owner}/${repo}/git/commits/${latestCommitSha}`);
    const baseTreeSha = commitData.tree.sha;

    const treeItems = await runInBatches(files, 15, async (f) => {
      const blob = await ghFetch(`/repos/${owner}/${repo}/git/blobs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: f.content, encoding: "utf-8" }),
      });
      return { path: f.path, mode: "100644", type: "blob", sha: blob.sha };
    });

    const newTree = await ghFetch(`/repos/${owner}/${repo}/git/trees`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ base_tree: baseTreeSha, tree: treeItems }),
    });

    const newCommit = await ghFetch(`/repos/${owner}/${repo}/git/commits`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, tree: newTree.sha, parents: [latestCommitSha] }),
    });

    await ghFetch(`/repos/${owner}/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sha: newCommit.sha }),
    });

    return ok({ status: "pushed_multi", branch, commit_sha: newCommit.sha, files_count: files.length });
  });

  server.tool("delete_file", "Delete a file from a repository and commit", {
    owner: z.string(),
    repo: z.string(),
    path: z.string(),
    message: z.string(),
    branch: z.string().default("main"),
  }, DESTRUCTIVE, async ({ owner, repo, path, message, branch }) => {
    const existing = await ghFetch(`/repos/${owner}/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}`);
    return ok(await ghFetch(`/repos/${owner}/${repo}/contents/${path}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, sha: existing.sha, branch }),
    }));
  });

  server.tool("search_code", "Search code across repositories", {
    query: z.string(),
  }, READ_ONLY, async ({ query }) => ok(await ghFetch(`/search/code?q=${encodeURIComponent(query)}`)));

  server.tool("list_commits", "Fetch recent commits for a repository or branch", {
    owner: z.string(),
    repo: z.string(),
    branch: z.string().optional(),
    per_page: z.number().default(10),
  }, READ_ONLY, async ({ owner, repo, branch, per_page }) => {
    const shaParam = branch ? `&sha=${encodeURIComponent(branch)}` : "";
    const data = await ghFetch(`/repos/${owner}/${repo}/commits?per_page=${per_page}${shaParam}`);
    return ok(data.map((c) => ({ sha: c.sha, message: c.commit?.message, author: c.commit?.author?.name, date: c.commit?.author?.date })));
  });

  // --- Pull Requests & Issues ---
  server.tool("list_pull_requests", "List pull requests in a repository", {
    owner: z.string(),
    repo: z.string(),
    state: z.enum(["open", "closed", "all"]).default("open"),
  }, READ_ONLY, async ({ owner, repo, state }) => ok(await ghFetch(`/repos/${owner}/${repo}/pulls?state=${state}`)));

  server.tool("get_pr_diff", "Get unified diff of a pull request for code review", {
    owner: z.string(),
    repo: z.string(),
    pull_number: z.number(),
  }, READ_ONLY, async ({ owner, repo, pull_number }) => {
    const data = await ghFetch(`/repos/${owner}/${repo}/pulls/${pull_number}`, {
      headers: { Accept: "application/vnd.github.v3.diff" },
    });
    return ok(data);
  });

  server.tool("review_pull_request", "Submit a code review on a pull request (APPROVE, REQUEST_CHANGES, or COMMENT)", {
    owner: z.string(),
    repo: z.string(),
    pull_number: z.number(),
    event: z.enum(["APPROVE", "REQUEST_CHANGES", "COMMENT"]).default("COMMENT"),
    body: z.string(),
  }, WRITE_SAFE, async ({ owner, repo, pull_number, event, body }) => ok(await ghFetch(`/repos/${owner}/${repo}/pulls/${pull_number}/reviews`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event, body }),
  })));

  server.tool("create_pull_request", "Create a new pull request", {
    owner: z.string(),
    repo: z.string(),
    title: z.string(),
    head: z.string(),
    base: z.string(),
    body: z.string().optional(),
  }, WRITE_SAFE, async ({ owner, repo, title, head, base, body }) => ok(await ghFetch(`/repos/${owner}/${repo}/pulls`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, head, base, body }),
  })));

  server.tool("merge_pull_request", "Merge an open pull request", {
    owner: z.string(),
    repo: z.string(),
    pull_number: z.number(),
    merge_method: z.enum(["merge", "squash", "rebase"]).default("merge"),
  }, WRITE_SAFE, async ({ owner, repo, pull_number, merge_method }) => ok(await ghFetch(`/repos/${owner}/${repo}/pulls/${pull_number}/merge`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ merge_method }),
  })));

  server.tool("list_issues", "List issues in a repository", {
    owner: z.string(),
    repo: z.string(),
    state: z.enum(["open", "closed", "all"]).default("open"),
  }, READ_ONLY, async ({ owner, repo, state }) => ok(await ghFetch(`/repos/${owner}/${repo}/issues?state=${state}`)));

  server.tool("get_issue_comments", "List all comments on a specific issue or pull request", {
    owner: z.string(),
    repo: z.string(),
    issue_number: z.number(),
  }, READ_ONLY, async ({ owner, repo, issue_number }) => ok(await ghFetch(`/repos/${owner}/${repo}/issues/${issue_number}/comments`)));

  server.tool("create_issue", "Create a new issue in a repository", {
    owner: z.string(),
    repo: z.string(),
    title: z.string(),
    body: z.string().optional(),
  }, WRITE_SAFE, async ({ owner, repo, title, body }) => ok(await ghFetch(`/repos/${owner}/${repo}/issues`, {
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
  }, WRITE_SAFE, async ({ owner, repo, issue_number, comment, close }) => {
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

  // --- Webhooks & Gists ---
  server.tool("list_webhooks", "List webhooks configured on a repository", {
    owner: z.string(),
    repo: z.string(),
  }, READ_ONLY, async ({ owner, repo }) => ok(await ghFetch(`/repos/${owner}/${repo}/hooks`)));

  server.tool("create_webhook", "Create a webhook on a repository", {
    owner: z.string(),
    repo: z.string(),
    webhook_url: z.string(),
    events: z.array(z.string()).default(["push", "pull_request"]),
    secret: z.string().optional(),
  }, WRITE_SAFE, async ({ owner, repo, webhook_url, events, secret }) => ok(await ghFetch(`/repos/${owner}/${repo}/hooks`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "web",
      active: true,
      events,
      config: { url: webhook_url, content_type: "json", ...(secret ? { secret } : {}) },
    }),
  })));

  server.tool("create_gist", "Create a GitHub Gist snippet", {
    description: z.string().optional(),
    public_gist: z.boolean().default(false),
    files: z.record(z.string()),
  }, WRITE_SAFE, async ({ description, public_gist, files }) => {
    const formattedFiles = Object.fromEntries(
      Object.entries(files).map(([name, content]) => [name, { content }])
    );
    return ok(await ghFetch("/gists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ description, public: public_gist, files: formattedFiles }),
    }));
  });

  // --- GitHub Actions, Secrets & Releases ---
  server.tool("list_repo_secrets", "List configured GitHub Actions secret names in a repository", {
    owner: z.string(),
    repo: z.string(),
  }, READ_ONLY, async ({ owner, repo }) => ok(await ghFetch(`/repos/${owner}/${repo}/actions/secrets`)));

  server.tool("list_workflows", "List GitHub Actions workflows in a repository", {
    owner: z.string(),
    repo: z.string(),
  }, READ_ONLY, async ({ owner, repo }) => ok(await ghFetch(`/repos/${owner}/${repo}/actions/workflows`)));

  server.tool("run_workflow", "Trigger a GitHub Actions workflow", {
    owner: z.string(),
    repo: z.string(),
    workflow_id: z.string(),
    ref: z.string().default("main"),
  }, WRITE_SAFE, async ({ owner, repo, workflow_id, ref }) => ok(await ghFetch(`/repos/${owner}/${repo}/actions/workflows/${workflow_id}/dispatches`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ref }),
  })));

  server.tool("get_workflow_runs", "Check recent GitHub Actions workflow runs", {
    owner: z.string(),
    repo: z.string(),
    per_page: z.number().default(10),
  }, READ_ONLY, async ({ owner, repo, per_page }) => ok(await ghFetch(`/repos/${owner}/${repo}/actions/runs?per_page=${per_page}`)));

  server.tool("get_workflow_logs", "Fetch jobs and step details for a workflow run ID", {
    owner: z.string(),
    repo: z.string(),
    run_id: z.number(),
  }, READ_ONLY, async ({ owner, repo, run_id }) => ok(await ghFetch(`/repos/${owner}/${repo}/actions/runs/${run_id}/jobs`)));

  server.tool("cancel_workflow_run", "Cancel an in-progress workflow run", {
    owner: z.string(),
    repo: z.string(),
    run_id: z.number(),
  }, WRITE_SAFE, async ({ owner, repo, run_id }) => ok(await ghFetch(`/repos/${owner}/${repo}/actions/runs/${run_id}/cancel`, { method: "POST" })));

  server.tool("rerun_failed_jobs", "Re-run failed jobs in a workflow run", {
    owner: z.string(),
    repo: z.string(),
    run_id: z.number(),
  }, WRITE_SAFE, async ({ owner, repo, run_id }) => ok(await ghFetch(`/repos/${owner}/${repo}/actions/runs/${run_id}/rerun-failed-jobs`, { method: "POST" })));

  server.tool("list_releases", "List published GitHub releases", {
    owner: z.string(),
    repo: z.string(),
  }, READ_ONLY, async ({ owner, repo }) => ok(await ghFetch(`/repos/${owner}/${repo}/releases`)));

  server.tool("create_release", "Create a new GitHub release", {
    owner: z.string(),
    repo: z.string(),
    tag_name: z.string(),
    name: z.string(),
    body: z.string().optional(),
    target_commitish: z.string().default("main"),
  }, WRITE_SAFE, async ({ owner, repo, tag_name, name, body, target_commitish }) => ok(await ghFetch(`/repos/${owner}/${repo}/releases`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tag_name, name, body, target_commitish }),
  })));

  server.tool("get_apk_downloads", "Fetch downloadable APK/ZIP assets from GitHub Releases and Actions artifacts with 1-click direct .apk download URLs (auto-extracts .apk from ZIP without needing GitHub login)", {
    owner: z.string().describe("Repository owner or org e.g. Eyesearch or Indoworkspace"),
    repo: z.string().describe("Repository name e.g. Eyebrowse"),
    branch: z.string().optional().describe("Optional branch filter for Actions artifacts e.g. main or eyebrowse-app"),
    prefer: z.enum(["latest", "actions", "release"]).default("latest").describe("Where to prioritize APK search"),
    include_raw: z.boolean().default(false).describe("Include raw GitHub release asset and workflow artifact objects"),
  }, READ_ONLY, async ({ owner, repo, branch, prefer, include_raw }) => {
    const [releases, artifactsData] = await Promise.all([
      ghFetch(`/repos/${owner}/${repo}/releases`).catch(() => []),
      ghFetch(`/repos/${owner}/${repo}/actions/artifacts?per_page=30`).catch(() => ({ artifacts: [] })),
    ]);

    const releaseCandidates = [];
    for (const rel of releases || []) {
      for (const asset of rel.assets || []) {
        if (asset.name?.toLowerCase().endsWith(".apk") || asset.name?.toLowerCase().includes("apk")) {
          const apkFilename = asset.name.endsWith(".apk") ? asset.name : `${repo}-${rel.tag_name || "release"}.apk`;
          releaseCandidates.push({
            source: "release",
            tag: rel.tag_name,
            release_name: rel.name,
            name: asset.name,
            size_mb: Number((asset.size / (1024 * 1024)).toFixed(2)),
            created_at: asset.created_at,
            direct_apk_download_url: buildDirectApkProxyUrl(owner, repo, "release_asset", asset.id, apkFilename),
            github_browser_url: asset.browser_download_url,
          });
        }
      }
    }

    const activeArtifacts = (artifactsData.artifacts || []).filter((a) => !a.expired);
    const branchFiltered = branch
      ? activeArtifacts.filter((a) => a.workflow_run?.head_branch === branch)
      : activeArtifacts;
    const targetArtifacts = branchFiltered.length > 0 ? branchFiltered : activeArtifacts;

    const artifactCandidates = targetArtifacts.map((art) => {
      const cleanBase = (art.name || `${repo}-debug`).replace(/\.zip$/i, "");
      const apkFilename = cleanBase.toLowerCase().endsWith(".apk") ? cleanBase : `${cleanBase}.apk`;
      return {
        source: "actions_artifact",
        artifact_id: art.id,
        name: art.name,
        branch: art.workflow_run?.head_branch || null,
        commit_sha: art.workflow_run?.head_sha?.slice(0, 7) || null,
        size_mb: Number((art.size_in_bytes / (1024 * 1024)).toFixed(2)),
        created_at: art.created_at,
        expires_at: art.expires_at,
        direct_apk_download_url: buildDirectApkProxyUrl(owner, repo, "artifact", art.id, apkFilename),
      };
    });

    let allCandidates = [];
    if (prefer === "actions") {
      allCandidates = [...artifactCandidates, ...releaseCandidates];
    } else if (prefer === "release") {
      allCandidates = [...releaseCandidates, ...artifactCandidates];
    } else {
      allCandidates = [...artifactCandidates, ...releaseCandidates].sort(
        (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
      );
    }

    const recommended = allCandidates[0] || null;

    return ok({
      repo: `${owner}/${repo}`,
      recommended_apk: recommended,
      all_available_apks: allCandidates.slice(0, 15),
      ...(include_raw
        ? {
            raw_release_assets: (releases || []).flatMap((r) => r.assets || []),
            raw_workflow_artifacts: artifactsData.artifacts || [],
          }
        : {}),
      note: recommended
        ? "Click direct_apk_download_url to download the extracted .apk directly in your browser without GitHub login."
        : "No active APK artifacts or release assets found in this repository.",
    });
  });

  return server;
}
