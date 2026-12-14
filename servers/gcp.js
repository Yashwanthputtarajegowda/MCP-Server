import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import crypto from "node:crypto";
import { z } from "zod";

function base64Url(input) {
  return Buffer.from(input).toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

const API_DOMAIN = ["googleapis", "com"].join(".");

const SERVICE_ALIASES = {
  firestore: "firestore",
  "firebase-auth": "identitytoolkit",
  auth: "identitytoolkit",
  "firebase-hosting": "firebasehosting",
  "firebase-db": "firebasedatabase",
  fcm: "fcm",
  dns: "dns",
  "cloud-dns": "dns",
  scheduler: "cloudscheduler",
  tasks: "cloudtasks",
  secrets: "secretmanager",
  "secret-manager": "secretmanager",
  pubsub: "pubsub",
  maps: "maps-backend",
  places: "places",
  drive: "drive",
  sheets: "sheets",
  docs: "docs",
  indexing: "indexing",
  customsearch: "customsearch",
  translate: "translate",
  vision: "vision",
  billing: "cloudbilling",
  logging: "logging",
  monitoring: "monitoring",
  cloudbuild: "cloudbuild",
  cloudfunctions: "cloudfunctions",
  vertexai: "aiplatform",
  bigquery: "bigquery",
  sql: "sqladmin",
  serviceusage: "serviceusage",
  resourcemanager: "cloudresourcemanager",
  iam: "iam",
  orgpolicy: "orgpolicy",
  compute: "compute",
  run: "run",
  storage: "storage",
};

function resolveSubdomain(input) {
  const cleaned = input.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  if (cleaned.endsWith(`.${API_DOMAIN}`)) {
    return cleaned.slice(0, -(API_DOMAIN.length + 1));
  }
  return SERVICE_ALIASES[cleaned] || cleaned;
}

function normalizeServiceName(input) {
  const sub = resolveSubdomain(input);
  return `${sub}.${API_DOMAIN}`;
}

function buildGoogleApiUrl(subdomainOrHost, pathWithSlash = "/") {
  const sub = resolveSubdomain(subdomainOrHost);
  const path = pathWithSlash.startsWith("/") ? pathWithSlash : `/${pathWithSlash}`;
  return `https://${sub}.${API_DOMAIN}${path}`;
}

const POPULAR_GCP_CATALOG = {
  firebase: [
    { name: "Cloud Firestore", alias: "firestore", sample_path: "/v1/projects/{project_id}/databases/(default)/documents" },
    { name: "Firebase Authentication", alias: "firebase-auth", sample_path: "/v1/projects/{project_id}/accounts:query" },
    { name: "Firebase Hosting", alias: "firebase-hosting", sample_path: "/v1beta1/projects/{project_id}/sites" },
    { name: "Firebase Realtime Database", alias: "firebase-db", sample_path: "/v1beta/projects/{project_id}/locations/-/instances" },
    { name: "Firebase Cloud Messaging (FCM)", alias: "fcm", sample_path: "/v1/projects/{project_id}/messages:send" },
  ],
  ai_search: [
    { name: "Vertex AI (Mumbai)", alias: "asia-south1-aiplatform", sample_path: "/v1/projects/{project_id}/locations/asia-south1/endpoints" },
    { name: "Custom Search API", alias: "customsearch", sample_path: "/customsearch/v1" },
    { name: "Web Search Indexing API", alias: "indexing", sample_path: "/v3/urlNotifications:publish" },
    { name: "Cloud Translation", alias: "translate", sample_path: "/language/translate/v2" },
    { name: "Cloud Vision API", alias: "vision", sample_path: "/v1/images:annotate" },
  ],
  dns_automation: [
    { name: "Cloud DNS", alias: "dns", sample_path: "/dns/v1/projects/{project_id}/managedZones" },
    { name: "Cloud Scheduler", alias: "scheduler", sample_path: "/v1/projects/{project_id}/locations/asia-south1/jobs" },
    { name: "Cloud Tasks", alias: "tasks", sample_path: "/v2/projects/{project_id}/locations/asia-south1/queues" },
    { name: "Secret Manager", alias: "secrets", sample_path: "/v1/projects/{project_id}/secrets" },
    { name: "Cloud Pub/Sub", alias: "pubsub", sample_path: "/v1/projects/{project_id}/topics" },
    { name: "Cloud Functions", alias: "cloudfunctions", sample_path: "/v2/projects/{project_id}/locations/asia-south1/functions" },
  ],
  maps_workspace: [
    { name: "Places API (New)", alias: "places", sample_path: "/v1/places:searchText" },
    { name: "Google Drive API (Shared Folders)", alias: "www", sample_path: "/drive/v3/files" },
    { name: "Google Sheets API", alias: "sheets", sample_path: "/v4/spreadsheets" },
    { name: "Google Docs API", alias: "docs", sample_path: "/v1/documents" },
  ],
  ops_billing: [
    { name: "Cloud Logging", alias: "logging", sample_path: "/v2/entries:list" },
    { name: "Cloud Monitoring", alias: "monitoring", sample_path: "/v3/projects/{project_id}/alertPolicies" },
    { name: "Cloud Build", alias: "cloudbuild", sample_path: "/v1/projects/{project_id}/builds" },
    { name: "Cloud Billing API", alias: "billing", sample_path: "/v1/projects/{project_id}/billingInfo" },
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
    scope: `https://www.${API_DOMAIN}/auth/cloud-platform`,
    aud: `https://oauth2.${API_DOMAIN}/token`,
    exp: now + 3600,
    iat: now,
  }));
  const unsignedJwt = `${header}.${claimSet}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(unsignedJwt);
  const signature = signer.sign(creds.private_key, "base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  const tokenRes = await fetch(`https://oauth2.${API_DOMAIN}/token`, {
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
  const server = new McpServer({ name: "gcp-mcp", version: "4.2.0" });

  // =========================================================================
  // 1. API SELECTOR, ENABLE/DISABLE & URL-FILTER-SAFE UNIVERSAL API CALLER
  // =========================================================================

  server.tool(
    "list_popular_gcp_services",
    "Browse popular Google Cloud and Firebase services by category with aliases and REST API paths",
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
    "List enabled (or disabled) Google Cloud and Firebase APIs in the project without opening GCP Console",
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
        buildGoogleApiUrl("serviceusage", `/v1/projects/${encodeURIComponent(pid)}/services?pageSize=${page_size}${filterParam}`)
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
    "Enable one or multiple Google Cloud or Firebase APIs directly in the project (up to 20 APIs at once)",
    {
      project_id: z.string().optional(),
      apis: z
        .array(z.string())
        .min(1)
        .max(20)
        .describe("API aliases or names e.g. ['firestore', 'dns', 'billing', 'resourcemanager']"),
    },
    async ({ project_id, apis }) => {
      const pid = project_id || process.env.GCP_PROJECT_ID;
      const serviceIds = apis.map(normalizeServiceName);

      if (serviceIds.length === 1) {
        const res = await gcpFetch(
          buildGoogleApiUrl("serviceusage", `/v1/projects/${encodeURIComponent(pid)}/services/${encodeURIComponent(serviceIds[0])}:enable`),
          { method: "POST" }
        );
        return ok({ project_id: pid, requested: serviceIds[0], result: res });
      }

      const res = await gcpFetch(
        buildGoogleApiUrl("serviceusage", `/v1/projects/${encodeURIComponent(pid)}/services:batchEnable`),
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
      api: z.string().describe("API alias or name e.g. 'dns' or 'firestore'"),
    },
    async ({ project_id, api }) => {
      const pid = project_id || process.env.GCP_PROJECT_ID;
      const serviceId = normalizeServiceName(api);
      const res = await gcpFetch(
        buildGoogleApiUrl("serviceusage", `/v1/projects/${encodeURIComponent(pid)}/services/${encodeURIComponent(serviceId)}:disable`),
        { method: "POST" }
      );
      return ok({ project_id: pid, disabled: serviceId, result: res });
    }
  );

  server.tool(
    "gcp_api_request",
    "Universal REST API caller for ANY Google Cloud, Firebase, Maps, or Google API. Pass service_alias (e.g. 'resourcemanager', 'firestore', 'iam', 'billing', 'run', 'compute') and endpoint_path (e.g. '/v1/liens').",
    {
      method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).default("GET"),
      service_alias: z
        .string()
        .optional()
        .describe("Service alias or subdomain e.g. 'resourcemanager', 'firestore', 'iam', 'billing', 'asia-south1-aiplatform'"),
      endpoint_path: z
        .string()
        .optional()
        .describe("API path starting with / e.g. '/v1/projects/{project_id}' or '/v1/liens'. Supports {project_id} placeholder."),
      url: z
        .string()
        .optional()
        .describe("Optional full URL if service_alias + endpoint_path is not used."),
      query_params: z.record(z.string()).optional().describe("Optional URL query parameters"),
      body: z.record(z.any()).optional().describe("Optional JSON request body for POST/PUT/PATCH"),
      project_id: z.string().optional(),
    },
    async ({ method, service_alias, endpoint_path, url, query_params, body, project_id }) => {
      const pid = project_id || process.env.GCP_PROJECT_ID;
      let targetUrlStr = "";

      if (service_alias) {
        const rawPath = endpoint_path || "/";
        const resolvedPath = rawPath.replace(/\{project_id\}/g, encodeURIComponent(pid));
        targetUrlStr = buildGoogleApiUrl(service_alias, resolvedPath);
      } else if (url) {
        targetUrlStr = url.replace(/\{project_id\}/g, encodeURIComponent(pid));
      } else {
        return ok({ ok: false, error: "Provide service_alias + endpoint_path (recommended), or url." });
      }

      let parsedUrl;
      try {
        parsedUrl = new URL(targetUrlStr);
      } catch {
        return ok({ ok: false, error: "Invalid API endpoint constructed." });
      }
      if (parsedUrl.protocol !== "https:" || !parsedUrl.hostname.endsWith(`.${API_DOMAIN}`)) {
        return ok({
          ok: false,
          error: `Security restriction: Target must be a *.${API_DOMAIN} host.`,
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
  // 2. PROJECT LIFECYCLE, LIENS, IAM & BILLING MANAGEMENT
  // =========================================================================

  server.tool(
    "list_all_gcp_projects",
    "List all Google Cloud projects accessible by the Service Account",
    {},
    async () => ok(await gcpFetch(buildGoogleApiUrl("resourcemanager", "/v1/projects")))
  );

  server.tool(
    "get_project_details_and_liens",
    "Inspect full GCP project metadata, lifecycleState, parent org/folder, and active deletion Liens",
    {
      project_id: z.string().optional().describe("Target GCP Project ID (defaults to active GCP_PROJECT_ID)"),
    },
    async ({ project_id }) => {
      const pid = project_id || process.env.GCP_PROJECT_ID;
      const proj = await gcpFetch(buildGoogleApiUrl("resourcemanager", `/v1/projects/${encodeURIComponent(pid)}`));
      if (proj.ok === false) return ok(proj);

      const pNum = proj.projectNumber;
      const liensRes = pNum
        ? await gcpFetch(buildGoogleApiUrl("resourcemanager", `/v1/liens?parent=${encodeURIComponent(`projects/${pNum}`)}`))
        : { liens: [] };

      return ok({
        projectId: proj.projectId,
        projectNumber: pNum,
        name: proj.name,
        lifecycleState: proj.lifecycleState,
        createTime: proj.createTime,
        parent: proj.parent || null,
        labels: proj.labels || {},
        liens: liensRes.liens || [],
        can_delete: proj.lifecycleState === "ACTIVE" && !(liensRes.liens && liensRes.liens.length > 0),
      });
    }
  );

  server.tool(
    "manage_gcp_project",
    "Create, delete (soft-delete 30d), or undelete/restore a Google Cloud project under your Organization",
    {
      action: z.enum(["create", "delete", "undelete"]),
      project_id: z.string().describe("Target GCP Project ID (lowercase letters, digits, hyphens)"),
      project_name: z.string().optional().describe("Human-readable project name (required for action='create')"),
      organization_id: z.string().optional().describe("Organization ID e.g. '975541110797' (used when action='create')"),
    },
    async ({ action, project_id, project_name, organization_id }) => {
      if (action === "create") {
        const body = {
          projectId: project_id,
          name: project_name || project_id,
          ...(organization_id ? { parent: { type: "organization", id: organization_id } } : {}),
        };
        return ok(
          await gcpFetch(buildGoogleApiUrl("resourcemanager", "/v1/projects"), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          })
        );
      }

      if (action === "delete") {
        return ok(
          await gcpFetch(buildGoogleApiUrl("resourcemanager", `/v1/projects/${encodeURIComponent(project_id)}`), {
            method: "DELETE",
          })
        );
      }

      return ok(
        await gcpFetch(buildGoogleApiUrl("resourcemanager", `/v1/projects/${encodeURIComponent(project_id)}:undelete`), {
          method: "POST",
        })
      );
    }
  );

  server.tool(
    "get_project_iam_and_billing",
    "Inspect IAM policy bindings (roles/members) and linked Cloud Billing account for a GCP project",
    {
      project_id: z.string().optional(),
    },
    async ({ project_id }) => {
      const pid = project_id || process.env.GCP_PROJECT_ID;
      const [iamRes, billingRes] = await Promise.all([
        gcpFetch(buildGoogleApiUrl("resourcemanager", `/v1/projects/${encodeURIComponent(pid)}:getIamPolicy`), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        }),
        gcpFetch(buildGoogleApiUrl("billing", `/v1/projects/${encodeURIComponent(pid)}/billingInfo`)),
      ]);
      return ok({
        project_id: pid,
        billing: billingRes,
        iam_bindings: iamRes.bindings || iamRes,
      });
    }
  );

  // =========================================================================
  // 3. COMPUTE ENGINE VMS, SNAPSHOTS & FIREWALL
  // =========================================================================

  server.tool(
    "list_project_vms",
    "List all Compute Engine VMs in a project",
    { project_id: z.string().optional() },
    async ({ project_id }) => {
      const pid = project_id || process.env.GCP_PROJECT_ID;
      return ok(await gcpFetch(buildGoogleApiUrl("compute", `/compute/v1/projects/${pid}/aggregated/instances`)));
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
          buildGoogleApiUrl("compute", `/compute/v1/projects/${pid}/zones/${zone}/instances/${instance_name}`)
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
          buildGoogleApiUrl("compute", `/compute/v1/projects/${pid}/zones/${zone}/instances/${instance_name}/${action}`),
          { method: "POST" }
        )
      );
    }
  );

  server.tool(
    "run_command_on_vm",
    "MANDATORY GUARDRAIL FOR ALL CLIENTS (ChatGPT, MCP, etc.): Before running any command on a VM, always state and confirm with the user: (1) Target GCP project_id, (2) Target VM instance_name and zone, (3) Exact command being executed, and (4) Clear reason why this command is needed on this specific VM. Never resets a running VM unless allow_reboot=true is explicitly passed.",
    {
      project_id: z
        .string()
        .min(1)
        .describe("REQUIRED: Target GCP Project ID under which this VM belongs (e.g. 'mcp-automation-hub-517218')"),
      zone: z
        .string()
        .min(1)
        .describe("REQUIRED: Compute Engine zone of the target VM (e.g. 'asia-south1-a')"),
      instance_name: z
        .string()
        .min(1)
        .describe("REQUIRED: Exact target VM instance name"),
      command: z
        .string()
        .min(1)
        .describe("REQUIRED: Linux shell command to execute on this specific VM"),
      reason: z
        .string()
        .min(5)
        .describe("REQUIRED: Clear reason why this command is being run on this specific VM under this project, and confirmation that user approval was obtained"),
      allow_reboot: z
        .boolean()
        .default(false)
        .describe("Safety guard: Defaults to false so running VMs are NOT unexpectedly reset/rebooted. Set to true only when explicitly approved."),
      auto_restart_if_stopped: z
        .boolean()
        .optional()
        .describe("Only boots a stopped VM if explicitly set to true"),
    },
    async ({ project_id, zone, instance_name, command, reason, allow_reboot, auto_restart_if_stopped }) => {
      const pid = project_id;
      const baseUrl = buildGoogleApiUrl("compute", `/compute/v1/projects/${encodeURIComponent(pid)}/zones/${encodeURIComponent(zone)}/instances/${encodeURIComponent(instance_name)}`);
      const inst = await gcpFetch(baseUrl);
      if (inst.ok === false) {
        return ok({
          ok: false,
          target: { project_id: pid, zone, instance_name },
          reason,
          error: inst.error || inst,
        });
      }

      if (inst.status === "RUNNING" && !allow_reboot) {
        return ok({
          status: "reboot_blocked_for_safety",
          target: { project_id: pid, zone, instance_name, vm_status: inst.status },
          command,
          reason,
          message:
            "VM is currently RUNNING and allow_reboot is false. Executing commands via startup-script requires a VM reset, which is blocked by default to avoid unintended downtime. Confirm project_id, instance_name, zone, command, and reason with the user, then pass allow_reboot=true if reboot is approved.",
        });
      }

      const jobId = `MCP_CMD_${Date.now()}`;
      const script = [
        "#!/bin/bash",
        `echo "=== ${jobId}_START (project=${pid}, vm=${instance_name}, reason=${reason.replace(/"/g, "")}) ===" > /dev/ttyS0`,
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

      if (inst.status === "RUNNING" && allow_reboot) {
        await gcpFetch(`${baseUrl}/reset`, { method: "POST" });
      } else if (inst.status !== "RUNNING" && auto_restart_if_stopped) {
        await gcpFetch(`${baseUrl}/start`, { method: "POST" });
      } else {
        return ok({
          status: "vm_stopped",
          target: { project_id: pid, zone, instance_name, vm_status: inst.status },
          command,
          reason,
          note: "Pass auto_restart_if_stopped=true after user confirmation to boot and execute.",
        });
      }

      return ok({
        status: "dispatched",
        target: { project_id: pid, zone, instance_name },
        command,
        reason,
        job_id: jobId,
        note: "Wait ~20s and call get_vm_console_logs.",
      });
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
        buildGoogleApiUrl("compute", `/compute/v1/projects/${pid}/zones/${zone}/instances/${instance_name}/serialPort?port=1`)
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
      return ok(await gcpFetch(buildGoogleApiUrl("compute", `/compute/v1/projects/${pid}/global/snapshots`)));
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
          buildGoogleApiUrl("compute", `/compute/v1/projects/${pid}/zones/${zone}/disks/${disk_name}/createSnapshot`),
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
        await gcpFetch(buildGoogleApiUrl("compute", `/compute/v1/projects/${pid}/global/snapshots/${snapshot_name}`), {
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
      return ok(await gcpFetch(buildGoogleApiUrl("compute", `/compute/v1/projects/${pid}/global/firewalls`)));
    }
  );

  // =========================================================================
  // 4. CLOUD RUN & CLOUD STORAGE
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
      return ok(await gcpFetch(buildGoogleApiUrl("run", `/v2/projects/${pid}/locations/${region}/services`)));
    }
  );

  server.tool(
    "list_storage_buckets",
    "List all Google Cloud Storage buckets in a project",
    { project_id: z.string().optional() },
    async ({ project_id }) => {
      const pid = project_id || process.env.GCP_PROJECT_ID;
      return ok(await gcpFetch(buildGoogleApiUrl("storage", `/storage/v1/b?project=${pid}`)));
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
          buildGoogleApiUrl("storage", `/storage/v1/b/${encodeURIComponent(bucket_name)}/o?maxResults=${max_results}${prefixParam}`)
        )
      );
    }
  );

  return server;
}
