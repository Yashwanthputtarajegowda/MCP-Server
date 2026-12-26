// Optional filter over which tools each route exposes.
//
// MCP_TOOL_ALLOWLIST  comma separated names; when set, only these are registered
// MCP_TOOL_DENYLIST   comma separated names or prefixes ending in *
// MCP_READONLY=1      only names starting with a read verb are registered
//
// With none of them set, every tool is registered exactly as before.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

const READ_PREFIXES = [
  "get_", "list_", "search_", "check_", "read_", "download_", "lookup_",
  "find_", "count_", "save_media", "verify_",
];

function list(name) {
  return (process.env[name] || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function matches(name, patterns) {
  return patterns.some((p) => (p.endsWith("*") ? name.startsWith(p.slice(0, -1)) : name === p));
}

export function allowed(name) {
  const allow = list("MCP_TOOL_ALLOWLIST");
  const deny = list("MCP_TOOL_DENYLIST");

  if (allow.length && !matches(name, allow)) return false;
  if (deny.length && matches(name, deny)) return false;
  if (process.env.MCP_READONLY === "1") {
    return READ_PREFIXES.some((prefix) => name.startsWith(prefix));
  }
  return true;
}

let installed = false;

export function installToolFilter() {
  if (installed) return;
  installed = true;

  const original = McpServer.prototype.tool;
  McpServer.prototype.tool = function filteredTool(name, ...rest) {
    if (!allowed(name)) return undefined;
    return original.call(this, name, ...rest);
  };
}
