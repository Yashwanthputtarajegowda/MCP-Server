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
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsignedJwt}.${signature}`,
    }),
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
  const server = new McpServer({ name: "gcp-mcp", version: "3.1.0" });

  // --- Projects & Compute Engine VMs ---
  server.tool("list_all_gcp_projects", "List all active Google Cloud projects accessible by the Service Account", {}, async () =>
    ok(await gcpFetch("https://cloudresourcemanager.googleapis.com/v1/projects"))
  );

  server.tool("list_project_vms", "List all Compute Engine VMs in a project", {
    project_id: z.string().optional(),
  }, async ({ project_id }) => {
    const pid = project_id || process.env.GCP_PROJECT_ID;
    return ok(await gcpFetch(`https://compute.googleapis.com/compute/v1/projects/${pid}/aggregated/instances`));
  });

  server.tool("get_vm_details", "Get detailed specs, external/internal IP addresses, machine type, and disk info for a specific VM", {
    project_id: z.string().optional(),
    zone: z.string(),
    instance_name: z.string(),
  }, async ({ project_id, zone, instance_name }) => {
    const pid = project_id || process.env.GCP_PROJECT_ID;
    return ok(await gcpFetch(`https://compute.googleapis.com/compute/v1/projects/${pid}/zones/${zone}/instances/${instance_name}`));
  });

  server.tool("control_vm_power", "Start, stop, or reset a Google Cloud VM instance", {
    project_id: z.string().optional(),
    zone: z.string(),
    instance_name: z.string(),
    action: z.enum(["start", "stop", "reset"]),
  }, async ({ project_id, zone, instance_name, action }) => {
    const pid = project_id || process.env.GCP_PROJECT_ID;
    return ok(await gcpFetch(`https://compute.googleapis.com/compute/v1/projects/${pid}/zones/${zone}/instances/${instance_name}/${action}`, {
      method: "POST",
    }));
  });

  server.tool("run_command_on_vm", "Execute any Linux shell command inside a GCP VM without SSH", {
    project_id: z.string().optional(),
    zone: z.string(),
    instance_name: z.string(),
    command: z.string(),
    auto_restart_if_stopped: z.boolean().optional(),
  }, async ({ project_id, zone, instance_name, command, auto_restart_if_stopped }) => {
    const pid = project_id || process.env.GCP_PROJECT_ID;
    const baseUrl = `https://compute.googleapis.com/compute/v1/projects/${encodeURIComponent(pid)}/zones/${encodeURIComponent(zone)}/instances/${encodeURIComponent(instance_name)}`;
    const inst = await gcpFetch(baseUrl);
    const jobId = `MCP_CMD_${Date.now()}`;
    const script = [
      "#!/bin/bash",
      `echo "=== ${jobId}_START ===" > /dev/ttyS0`,
      `${command} > /tmp/${jobId}.out 2>&1`,
      `EXIT_CODE=$?`,
      `cat /tmp/${jobId}.out > /dev/ttyS0`,
      `echo "=== ${jobId}_END (exit=$EXIT_CODE) ===" > /dev/ttyS0`,
    ].join("\n");
    const items = (inst.metadata?.items || []).filter(
      (i) => i.key !== "startup-script" && i.key !== "serial-port-logging-enable"
    );
    items.push(
      { key: "serial-port-logging-enable", value: "true" },
      { key: "startup-script", value: script }
    );
    await gcpFetch(`${baseUrl}/setMetadata`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fingerprint: inst.metadata.fingerprint, items }),
    });
    if (inst.status === "RUNNING") {
      await gcpFetch(`${baseUrl}/reset`, { method: "POST" });
    } else if (auto_restart_if_stopped) {
      await gcpFetch(`${baseUrl}/start`, { method: "POST" });
    } else {
      return ok({ status: "vm_stopped", note: "Pass auto_restart_if_stopped=true to boot and execute." });
    }
    return ok({ status: "dispatched", job_id: jobId, note: "Wait ~20s and call get_vm_console_logs." });
  });

  server.tool("get_vm_console_logs", "Fetch the latest serial console output logs from a GCP VM", {
    project_id: z.string().optional(),
    zone: z.string(),
    instance_name: z.string(),
  }, async ({ project_id, zone, instance_name }) => {
    const pid = project_id || process.env.GCP_PROJECT_ID;
    const data = await gcpFetch(`https://compute.googleapis.com/compute/v1/projects/${pid}/zones/${zone}/instances/${instance_name}/serialPort?port=1`);
    const out = data.contents || "";
    const idx = out.lastIndexOf("=== MCP_CMD_");
    return ok({ output: idx !== -1 ? out.slice(Math.max(0, idx - 200)) : out.slice(-3000) });
  });

  // --- Snapshots & Firewall ---
  server.tool("list_snapshots", "List all Compute Engine disk snapshots in a project", {
    project_id: z.string().optional(),
  }, async ({ project_id }) => {
    const pid = project_id || process.env.GCP_PROJECT_ID;
    return ok(await gcpFetch(`https://compute.googleapis.com/compute/v1/projects/${pid}/global/snapshots`));
  });

  server.tool("create_snapshot", "Create a backup disk snapshot from a Compute Engine persistent disk", {
    project_id: z.string().optional(),
    zone: z.string(),
    disk_name: z.string().describe("Source disk name (usually same as VM instance_name)"),
    snapshot_name: z.string().describe("Lowercase name e.g. backup-2026-12-13"),
    description: z.string().optional(),
  }, async ({ project_id, zone, disk_name, snapshot_name, description }) => {
    const pid = project_id || process.env.GCP_PROJECT_ID;
    return ok(await gcpFetch(`https://compute.googleapis.com/compute/v1/projects/${pid}/zones/${zone}/disks/${disk_name}/createSnapshot`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: snapshot_name, ...(description ? { description } : {}) }),
    }));
  });

  server.tool("delete_snapshot", "Permanently delete a Compute Engine snapshot", {
    project_id: z.string().optional(),
    snapshot_name: z.string(),
  }, async ({ project_id, snapshot_name }) => {
    const pid = project_id || process.env.GCP_PROJECT_ID;
    return ok(await gcpFetch(`https://compute.googleapis.com/compute/v1/projects/${pid}/global/snapshots/${snapshot_name}`, {
      method: "DELETE",
    }));
  });

  server.tool("list_firewall_rules", "List VPC firewall rules and open ports in a GCP project", {
    project_id: z.string().optional(),
  }, async ({ project_id }) => {
    const pid = project_id || process.env.GCP_PROJECT_ID;
    return ok(await gcpFetch(`https://compute.googleapis.com/compute/v1/projects/${pid}/global/firewalls`));
  });

  // --- Cloud Run & Cloud Storage ---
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

  server.tool("list_bucket_objects", "List files/objects inside a specific Google Cloud Storage bucket", {
    bucket_name: z.string(),
    prefix: z.string().optional(),
    max_results: z.number().default(50),
  }, async ({ bucket_name, prefix, max_results }) => {
    const prefixParam = prefix ? `&prefix=${encodeURIComponent(prefix)}` : "";
    return ok(await gcpFetch(`https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket_name)}/o?maxResults=${max_results}${prefixParam}`));
  });

  return server;
}
