import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import crypto from "node:crypto";
import { z } from "zod";

function base64Url(input) {
  return Buffer.from(input).toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

async function getGcpAccessToken() {
  const rawJson = process.env.GCP_SERVICE_ACCOUNT_JSON;
  if (!rawJson) throw new Error("Missing GCP_SERVICE_ACCOUNT_JSON in environment variables.");
  const creds = JSON.parse(rawJson);
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claimSet = base64Url(JSON.stringify({
    iss: creds.client_email,
    scope: "https://www.googleapis.com/auth/cloud-platform",
    aud: "https://oauth2.googleapis.com/token",
    exp: now + 3600,
    iat: now,
  }));
  const unsignedJwt = `${header}.${claimSet}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(unsignedJwt);
  const signature = signer.sign(creds.private_key, "base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsignedJwt}.${signature}` }),
  });
  const tokenData = await tokenRes.json();
  if (!tokenData.access_token) throw new Error(`GCP OAuth error: ${JSON.stringify(tokenData)}`);
  return tokenData.access_token;
}

async function gcpFetch(url, options = {}) {
  const token = await getGcpAccessToken();
  const res = await fetch(url, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, ...(options.headers || {}) },
  });
  const text = await res.text();
  return text ? JSON.parse(text) : { status: res.status };
}

const ok = (data) => ({ content: [{ type: "text", text: JSON.stringify(data, null, 2) }] });

export function createGcpServer() {
  const server = new McpServer({ name: "gcp-mcp", version: "2.0.0" });

  server.tool("list_all_gcp_projects", "List all active Google Cloud projects accessible by the Service Account", {}, async () =>
    ok(await gcpFetch("https://cloudresourcemanager.googleapis.com/v1/projects"))
  );

  server.tool("list_project_vms", "List all Compute Engine VMs in a project", {
    project_id: z.string().optional(),
  }, async ({ project_id }) => {
    const pid = project_id || process.env.GCP_PROJECT_ID;
    return ok(await gcpFetch(`https://compute.googleapis.com/compute/v1/projects/${pid}/aggregated/instances`));
  });

  server.tool("control_vm_power", "Start, stop, or reset a Google Cloud VM instance", {
    project_id: z.string().optional(),
    zone: z.string(),
    instance_name: z.string(),
    action: z.enum(["start", "stop", "reset"]),
  }, async ({ project_id, zone, instance_name, action }) => {
    const pid = project_id || process.env.GCP_PROJECT_ID;
    return ok(await gcpFetch(`https://compute.googleapis.com/compute/v1/projects/${pid}/zones/${zone}/instances/${instance_name}/${action}`, { method: "POST" }));
  });

  server.tool("get_vm_console_logs", "Fetch the latest serial console output logs from a GCP VM", {
    project_id: z.string().optional(),
    zone: z.string(),
    instance_name: z.string(),
  }, async ({ project_id, zone, instance_name }) => {
    const pid = project_id || process.env.GCP_PROJECT_ID;
    return ok(await gcpFetch(`https://compute.googleapis.com/compute/v1/projects/${pid}/zones/${zone}/instances/${instance_name}/serialPort`));
  });

  server.tool("list_snapshots", "List all Compute Engine disk snapshots in a project", {
    project_id: z.string().optional(),
  }, async ({ project_id }) => {
    const pid = project_id || process.env.GCP_PROJECT_ID;
    return ok(await gcpFetch(`https://compute.googleapis.com/compute/v1/projects/${pid}/global/snapshots`));
  });

  server.tool("delete_snapshot", "Permanently delete a Compute Engine snapshot", {
    project_id: z.string().optional(),
    snapshot_name: z.string(),
  }, async ({ project_id, snapshot_name }) => {
    const pid = project_id || process.env.GCP_PROJECT_ID;
    return ok(await gcpFetch(`https://compute.googleapis.com/compute/v1/projects/${pid}/global/snapshots/${snapshot_name}`, { method: "DELETE" }));
  });

  server.tool("list_cloud_run_services", "List all Cloud Run services and live URLs in a project", {
    project_id: z.string().optional(),
    region: z.string().default("asia-south1"),
  }, async ({ project_id, region }) => {
    const pid = project_id || process.env.GCP_PROJECT_ID;
    return ok(await gcpFetch(`https://run.googleapis.com/v2/projects/${pid}/locations/${region}/services`));
  });

  server.tool("list_storage_buckets", "List all Google Cloud Storage buckets in a project", {
    project_id: z.string().optional(),
  }, async ({ project_id }) => {
    const pid = project_id || process.env.GCP_PROJECT_ID;
    return ok(await gcpFetch(`https://storage.googleapis.com/storage/v1/b?project=${pid}`));
  });

  return server;
}
