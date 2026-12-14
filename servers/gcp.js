import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import crypto from "node:crypto";
import { z } from "zod";

function base64Url(input) {
  return Buffer.from(input).toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

const SERVICE_ALIASES = {
  firestore: "firestore.googleapis.com",
  "firebase-auth": "identitytoolkit.googleapis.com",
  auth: "identitytoolkit.googleapis.com",
  "firebase-hosting": "firebasehosting.googleapis.com",
  "firebase-db": "firebasedatabase.googleapis.com",
  fcm: "fcm.googleapis.com",
  dns: "dns.googleapis.com",
  "cloud-dns": "dns.googleapis.com",
  scheduler: "cloudscheduler.googleapis.com",
  tasks: "cloudtasks.googleapis.com",
  secrets: "secretmanager.googleapis.com",
  "secret-manager": "secretmanager.googleapis.com",
  pubsub: "pubsub.googleapis.com",
  maps: "maps-backend.googleapis.com",
  places: "places.googleapis.com",
  drive: "drive.googleapis.com",
  sheets: "sheets.googleapis.com",
  docs: "docs.googleapis.com",
  indexing: "indexing.googleapis.com",
  customsearch: "customsearch.googleapis.com",
  translate: "translate.googleapis.com",
  vision: "vision.googleapis.com",
  billing: "cloudbilling.googleapis.com",
  logging: "logging.googleapis.com",
  monitoring: "monitoring.googleapis.com",
  cloudbuild: "cloudbuild.googleapis.com",
  cloudfunctions: "cloudfunctions.googleapis.com",
  vertexai: "aiplatform.googleapis.com",
  bigquery: "bigquery.googleapis.com",
  sql: "sqladmin.googleapis.com",
  serviceusage: "serviceusage.googleapis.com",
};

function normalizeServiceName(input) {
  const cleaned = input.trim().toLowerCase();
  if (SERVICE_ALIASES[cleaned]) return SERVICE_ALIASES[cleaned];
  if (!cleaned.includes(".")) return `${cleaned}.googleapis.com`;
  return cleaned;
}

const POPULAR_GCP_CATALOG = {
  firebase: [
    { name: "Cloud Firestore", service: "firestore.googleapis.com", sample_url: "https://firestore.googleapis.com/v1/projects/{project_id}/databases/(default)/documents" },
    { name: "Firebase Authentication", service: "identitytoolkit.googleapis.com", sample_url: "https://identitytoolkit.googleapis.com/v1/projects/{project_id}/accounts:query" },
    { name: "Firebase Hosting", service: "firebasehosting.googleapis.com", sample_url: "https://firebasehosting.googleapis.com/v1beta1/projects/{project_id}/sites" },
    { name: "Firebase Realtime Database", service: "firebasedatabase.googleapis.com", sample_url: "https://firebasedatabase.googleapis.com/v1beta/projects/{project_id}/locations/-/instances" },
    { name: "Firebase Cloud Messaging (FCM)", service: "fcm.googleapis.com", sample_url: "https://fcm.googleapis.com/v1/projects/{project_id}/messages:send" },
  ],
  ai_search: [
    { name: "Vertex AI", service: "aiplatform.googleapis.com", sample_url: "https://asia-south1-aiplatform.googleapis.com/v1/projects/{project_id}/locations/asia-south1/endpoints" },
    { name: "Custom Search API", service: "customsearch.googleapis.com", sample_url: "https://customsearch.googleapis.com/customsearch/v1" },
    { name: "Web Search Indexing API", service: "indexing.googleapis.com", sample_url: "https://indexing.googleapis.com/v3/urlNotifications:publish" },
    { name: "Cloud Translation", service: "translate.googleapis.com", sample_url: "https://translation.googleapis.com/language/translate/v2" },
    { name: "Cloud Vision API", service: "vision.googleapis.com", sample_url: "https://vision.googleapis.com/v1/images:annotate" },
  ],
  dns_automation: [
    { name: "Cloud DNS", service: "dns.googleapis.com", sample_url: "https://dns.googleapis.com/dns/v1/projects/{project_id}/managedZones" },
    { name: "Cloud Scheduler", service: "cloudscheduler.googleapis.com", sample_url: "https://cloudscheduler.googleapis.com/v1/projects/{project_id}/locations/asia-south1/jobs" },
    { name: "Cloud Tasks", service: "cloudtasks.googleapis.com", sample_url: "https://cloudtasks.googleapis.com/v2/projects/{project_id}/locations/asia-south1/queues" },
    { name: "Secret Manager", service: "secretmanager.googleapis.com", sample_url: "https://secretmanager.googleapis.com/v1/projects/{project_id}/secrets" },
    { name: "Cloud Pub/Sub", service: "pubsub.googleapis.com", sample_url: "https://pubsub.googleapis.com/v1/projects/{project_id}/topics" },
    { name: "Cloud Functions", service: "cloudfunctions.googleapis.com", sample_url: "https://cloudfunctions.googleapis.com/v2/projects/{project_id}/locations/asia-south1/functions" },
  ],
  maps_workspace: [
    { name: "Places API (New)", service: "places.googleapis.com", sample_url: "https://places.googleapis.com/v1/places:searchText" },
    { name: "Google Drive API (Shared Folders)", service: "drive.googleapis.com", sample_url: "https://www.googleapis.com/drive/v3/files" },
    { name: "Google Sheets API", service: "sheets.googleapis.com", sample_url: "https://sheets.googleapis.com/v4/spreadsheets" },
    { name: "Google Docs API", service: "docs.googleapis.com", sample_url: "https://docs.googleapis.com/v1/documents" },
  ],
  ops_billing: [
    { name: "Cloud Logging", service: "logging.googleapis.com", sample_url: "https://logging.googleapis.com/v2/entries:list" },
    { name: "Cloud Monitoring", service: "monitoring.googleapis.com", sample_url: "https://monitoring.googleapis.com/v3/projects/{project_id}/alertPolicies" },
    { name: "Cloud Build", service: "cloudbuild.googleapis.com", sample_url: "https://cloudbuild.googleapis.com/v1/projects/{project_id}/builds" },
    { name: "Cloud Billing API", service: "cloudbilling.googleapis.com", sample_url: "https://cloudbilling.googleapis.com/v1/projects/{project_id}/billingInfo" },
  ],
};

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
  let parsed;
  try {
    parsed = text ? JSON.parse(text) : { status: res.status };
  } catch {
    parsed = { status: res.status, raw: text };
  }
  if (!res.ok) {
    return { ok: false, httpStatus: res.status, error: parsed.error || parsed };
  }
  return parsed;
}

const ok = (data) => ({ content: [{ type: "text", text: JSON.stringify(data, null, 2) }] });

export function createGcpServer() {
  const server = new McpServer({ name: "gcp-mcp", version: "4.0.0" });

  // =========================================================================
  // 1. API SELECTOR, ENABLE/DISABLE & UNIVERSAL GOOGLE CLOUD / FIREBASE CALLER
  // =========================================================================

  server.tool(
    "list_popular_gcp_services",
    "Browse popular Google Cloud & Firebase services by category with exact service names and sample REST API endpoints",
    {
      category: z.enum(["all", "firebase", "ai_search", "dns_automation", "maps_workspace", "ops_billing"]).default("all"),
    },
    async ({ category }) => {
      if (category === "all") return ok(POPULAR_GCP_CATALOG);
      return ok({ [category]: POPULAR_GCP_CATALOG[category] });
    }
  );

  server.tool(
    "list_gcp_apis",
    "List enabled (or disabled) Google Cloud & Firebase APIs in the project without opening GCP Console",
    {
      project_id: z.string().optional(),
      state: z.enum(["ENABLED", "DISABLED", "ALL"]).default("ENABLED"),
      search: z.string().optional().describe("Optional keyword filter e.g. 'firebase', 'dns', 'drive', 'maps'"),
      page_size: z.number().min(1).max(200).default(100),
    },
    async ({ project_id, state, search, page_size }) => {
      const pid = project_id || process.env.GCP_PROJECT_ID;
      const filterParam = state === "ALL" ? "" : `&filter=${encodeURIComponent(`state:${state}`)}`;
      const data = await gcpFetch(
        `https://serviceusage.googleapis.com/v1/projects/${encodeURIComponent(pid)}/services?pageSize=${page_size}${filterParam}`
      );
      if (data.ok === false) return ok(data);

      let services = (data.services || []).map((s) => ({
        name: s.config?.name || s.name?.split("/").pop(),
        title: s.config?.title || "",
        state: s.state,
      }));

      if (search) {
        const q = search.toLowerCase();
        services = services.filter(
          (s) => s.name?.toLowerCase().includes(q) || s.title?.toLowerCase().includes(q)
        );
      }

      return ok({
        project_id: pid,
        count: services.length,
        services,
        nextPageToken: data.nextPageToken || null,
      });
    }
  );

  server.tool(
    "enable_gcp_apis",
    "Enable one or multiple Google Cloud / Firebase APIs directly in the project (up to 20 APIs at once)",
    {
      project_id: z.string().optional(),
      apis: z
        .array(z.string())
        .min(1)
        .max(20)
        .describe("API names or aliases e.g. ['firestore.googleapis.com', 'dns.googleapis.com'] or ['firestore', 'dns']"),
    },
    async ({ project_id, apis }) => {
      const pid = project_id || process.env.GCP_PROJECT_ID;
      const serviceIds = apis.map(normalizeServiceName);

      if (serviceIds.length === 1) {
        const res = await gcpFetch(
          `https://serviceusage.googleapis.com/v1/projects/${encodeURIComponent(pid)}/services/${encodeURIComponent(serviceIds[0])}:enable`,
          { method: "POST" }
        );
        return ok({ project_id: pid, requested: serviceIds[0], result: res });
      }

      const res = await gcpFetch(
        `https://serviceusage.googleapis.com/v1/projects/${encodeURIComponent(pid)}/services:batchEnable`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ serviceIds }),
        }
      );
      return ok({ project_id: pid, requested: serviceIds, result: res });
    }
  );

  server.tool(
    "disable_gcp_api",
    "Disable an unused Google Cloud or Firebase API in the project",
    {
      project_id: z.string().optional(),
      api: z.string().describe("API name or alias e.g. 'dns.googleapis.com' or 'dns'"),
    },
    async ({ project_id, api }) => {
      const pid = project_id || process.env.GCP_PROJECT_ID;
      const serviceId = normalizeServiceName(api);
      const res = await gcpFetch(
        `https://serviceusage.googleapis.com/v1/projects/${encodeURIComponent(pid)}/services/${encodeURIComponent(serviceId)}:disable`,
        { method: "POST" }
      );
      return ok({ project_id: pid, disabled: serviceId, result: res });
    }
  );

  server.tool(
    "gcp_api_request",
    "Universal REST API caller for ANY enabled Google Cloud, Firebase, Maps, or Google API using the existing Service Account token",
    {
      method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).default("GET"),
      url: z
        .string()
        .describe("Full https://*.googleapis.com/... URL. You may use {project_id} placeholder in the URL."),
      query_params: z.record(z.string()).optional().describe("Optional URL query parameters"),
      body: z.record(z.any()).optional().describe("Optional JSON request body for POST/PUT/PATCH"),
      project_id: z.string().optional(),
    },
    async ({ method, url, query_params, body, project_id }) => {
      const pid = project_id || process.env.GCP_PROJECT_ID;
      const resolvedUrlStr = url.replace(/\{project_id\}/g, encodeURIComponent(pid));
      let parsedUrl;
      try {
        parsedUrl = new URL(resolvedUrlStr);
      } catch {
        return ok({ ok: false, error: "Invalid URL provided." });
      }
      if (parsedUrl.protocol !== "https:" || !parsedUrl.hostname.endsWith(".googleapis.com")) {
        return ok({
          ok: false,
          error: "Security restriction: URL must use https:// and target a *.googleapis.com domain.",
        });
      }
      if (query_params) {
        for (const [k, v] of Object.entries(query_params)) {
          parsedUrl.searchParams.set(k, v);
        }
      }
      const options = { method };
      if (body && ["POST", "PUT", "PATCH"].includes(method)) {
        options.headers = { "Content-Type": "application/json" };
        options.body = JSON.stringify(body);
      }
      return ok(await gcpFetch(parsedUrl.toString(), options));
    }
  );

  // =========================================================================
  // 2. CORE INFRASTRUCTURE (PROJECTS, COMPUTE ENGINE VMS, SNAPSHOTS, FIREWALL)
  // =========================================================================

  server.tool(
    "list_all_gcp_projects",
    "List all active Google Cloud projects accessible by the Service Account",
    {},
    async () => ok(await gcpFetch("https://cloudresourcemanager.googleapis.com/v1/projects"))
  );

  server.tool(
    "list_project_vms",
    "List all Compute Engine VMs in a project",
    { project_id: z.string().optional() },
    async ({ project_id }) => {
      const pid = project_id || process.env.GCP_PROJECT_ID;
      return ok(await gcpFetch(`https://compute.googleapis.com/compute/v1/projects/${pid}/aggregated/instances`));
    }
  );

  server.tool(
    "get_vm_details",
    "Get detailed specs, external/internal IP addresses, machine type, and disk info for a specific VM",
    {
      project_id: z.string().optional(),
      zone: z.string(),
      instance_name: z.string(),
    },
    async ({ project_id, zone, instance_name }) => {
      const pid = project_id || process.env.GCP_PROJECT_ID;
      return ok(
        await gcpFetch(
          `https://compute.googleapis.com/compute/v1/projects/${pid}/zones/${zone}/instances/${instance_name}`
        )
      );
    }
  );

  server.tool(
    "control_vm_power",
    "Start, stop, or reset a Google Cloud VM instance",
    {
      project_id: z.string().optional(),
      zone: z.string(),
      instance_name: z.string(),
      action: z.enum(["start", "stop", "reset"]),
    },
    async ({ project_id, zone, instance_name, action }) => {
      const pid = project_id || process.env.GCP_PROJECT_ID;
      return ok(
        await gcpFetch(
          `https://compute.googleapis.com/compute/v1/projects/${pid}/zones/${zone}/instances/${instance_name}/${action}`,
          { method: "POST" }
        )
      );
    }
  );

  server.tool(
    "run_command_on_vm",
    "Execute any Linux shell command inside a GCP VM without SSH",
    {
      project_id: z.string().optional(),
      zone: z.string(),
      instance_name: z.string(),
      command: z.string(),
      auto_restart_if_stopped: z.boolean().optional(),
    },
    async ({ project_id, zone, instance_name, command, auto_restart_if_stopped }) => {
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
    }
  );

  server.tool(
    "get_vm_console_logs",
    "Fetch the latest serial console output logs from a GCP VM",
    {
      project_id: z.string().optional(),
      zone: z.string(),
      instance_name: z.string(),
    },
    async ({ project_id, zone, instance_name }) => {
      const pid = project_id || process.env.GCP_PROJECT_ID;
      const data = await gcpFetch(
        `https://compute.googleapis.com/compute/v1/projects/${pid}/zones/${zone}/instances/${instance_name}/serialPort?port=1`
      );
      const out = data.contents || "";
      const idx = out.lastIndexOf("=== MCP_CMD_");
      return ok({ output: idx !== -1 ? out.slice(Math.max(0, idx - 200)) : out.slice(-3000) });
    }
  );

  server.tool(
    "list_snapshots",
    "List all Compute Engine disk snapshots in a project",
    { project_id: z.string().optional() },
    async ({ project_id }) => {
      const pid = project_id || process.env.GCP_PROJECT_ID;
      return ok(await gcpFetch(`https://compute.googleapis.com/compute/v1/projects/${pid}/global/snapshots`));
    }
  );

  server.tool(
    "create_snapshot",
    "Create a backup disk snapshot from a Compute Engine persistent disk",
    {
      project_id: z.string().optional(),
      zone: z.string(),
      disk_name: z.string().describe("Source disk name (usually same as VM instance_name)"),
      snapshot_name: z.string().describe("Lowercase name e.g. backup-2026-12-13"),
      description: z.string().optional(),
    },
    async ({ project_id, zone, disk_name, snapshot_name, description }) => {
      const pid = project_id || process.env.GCP_PROJECT_ID;
      return ok(
        await gcpFetch(
          `https://compute.googleapis.com/compute/v1/projects/${pid}/zones/${zone}/disks/${disk_name}/createSnapshot`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: snapshot_name, ...(description ? { description } : {}) }),
          }
        )
      );
    }
  );

  server.tool(
    "delete_snapshot",
    "Permanently delete a Compute Engine snapshot",
    {
      project_id: z.string().optional(),
      snapshot_name: z.string(),
    },
    async ({ project_id, snapshot_name }) => {
      const pid = project_id || process.env.GCP_PROJECT_ID;
      return ok(
        await gcpFetch(`https://compute.googleapis.com/compute/v1/projects/${pid}/global/snapshots/${snapshot_name}`, {
          method: "DELETE",
        })
      );
    }
  );

  server.tool(
    "list_firewall_rules",
    "List VPC firewall rules and open ports in a GCP project",
    { project_id: z.string().optional() },
    async ({ project_id }) => {
      const pid = project_id || process.env.GCP_PROJECT_ID;
      return ok(await gcpFetch(`https://compute.googleapis.com/compute/v1/projects/${pid}/global/firewalls`));
    }
  );

  // =========================================================================
  // 3. CLOUD RUN & CLOUD STORAGE
  // =========================================================================

  server.tool(
    "list_cloud_run_services",
    "List all Cloud Run services and live URLs in a project",
    {
      project_id: z.string().optional(),
      region: z.string().default("asia-south1"),
    },
    async ({ project_id, region }) => {
      const pid = project_id || process.env.GCP_PROJECT_ID;
      return ok(await gcpFetch(`https://run.googleapis.com/v2/projects/${pid}/locations/${region}/services`));
    }
  );

  server.tool(
    "list_storage_buckets",
    "List all Google Cloud Storage buckets in a project",
    { project_id: z.string().optional() },
    async ({ project_id }) => {
      const pid = project_id || process.env.GCP_PROJECT_ID;
      return ok(await gcpFetch(`https://storage.googleapis.com/storage/v1/b?project=${pid}`));
    }
  );

  server.tool(
    "list_bucket_objects",
    "List files/objects inside a specific Google Cloud Storage bucket",
    {
      bucket_name: z.string(),
      prefix: z.string().optional(),
      max_results: z.number().default(50),
    },
    async ({ bucket_name, prefix, max_results }) => {
      const prefixParam = prefix ? `&prefix=${encodeURIComponent(prefix)}` : "";
      return ok(
        await gcpFetch(
          `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket_name)}/o?maxResults=${max_results}${prefixParam}`
        )
      );
    }
  );

  return server;
}
