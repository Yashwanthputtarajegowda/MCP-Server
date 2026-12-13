import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import crypto from "node:crypto";
import { z } from "zod";

function base64Url(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

async function getGcpAccessToken() {
  const rawJson = process.env.GCP_SERVICE_ACCOUNT_JSON;
  if (!rawJson) {
    throw new Error("Missing GCP_SERVICE_ACCOUNT_JSON in environment variables.");
  }

  const creds = JSON.parse(rawJson);
  const now = Math.floor(Date.now() / 1000);

  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claimSet = base64Url(
    JSON.stringify({
      iss: creds.client_email,
      scope: "https://www.googleapis.com/auth/cloud-platform",
      aud: "https://oauth2.googleapis.com/token",
      exp: now + 3600,
      iat: now,
    })
  );

  const unsignedJwt = `${header}.${claimSet}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(unsignedJwt);
  const signature = signer
    .sign(creds.private_key, "base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");

  const jwt = `${unsignedJwt}.${signature}`;

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });
  const tokenData = await tokenRes.json();
  if (!tokenData.access_token) {
    throw new Error(`GCP OAuth error: ${JSON.stringify(tokenData)}`);
  }
  return tokenData.access_token;
}

export function createGcpServer() {
  const server = new McpServer({
    name: "gcp-mcp",
    version: "1.0.0",
  });

  server.tool(
    "list_vms",
    "List Compute Engine VM instances across all zones in a GCP project",
    {
      project_id: z.string().optional().describe("GCP Project ID (defaults to GCP_PROJECT_ID env var)"),
    },
    async ({ project_id }) => {
      try {
        const projectId = project_id || process.env.GCP_PROJECT_ID;
        if (!projectId) {
          return { content: [{ type: "text", text: "Missing GCP_PROJECT_ID." }] };
        }
        const token = await getGcpAccessToken();
        const res = await fetch(
          `https://compute.googleapis.com/compute/v1/projects/${projectId}/aggregated/instances`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        const data = await res.json();
        return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: err.message }] };
      }
    }
  );

  server.tool(
    "control_vm_power",
    "Start, stop, or reset a Google Compute Engine VM instance",
    {
      project_id: z.string().optional(),
      zone: z.string().describe("GCP Zone e.g. asia-south1-a"),
      instance_name: z.string(),
      action: z.enum(["start", "stop", "reset"]),
    },
    async ({ project_id, zone, instance_name, action }) => {
      try {
        const projectId = project_id || process.env.GCP_PROJECT_ID;
        if (!projectId) {
          return { content: [{ type: "text", text: "Missing GCP_PROJECT_ID." }] };
        }
        const token = await getGcpAccessToken();
        const res = await fetch(
          `https://compute.googleapis.com/compute/v1/projects/${projectId}/zones/${zone}/instances/${instance_name}/${action}`,
          {
            method: "POST",
            headers: { Authorization: `Bearer ${token}` },
          }
        );
        const data = await res.json();
        return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: err.message }] };
      }
    }
  );

  server.tool(
    "list_cloud_run_services",
    "List Cloud Run services in a GCP project and region",
    {
      project_id: z.string().optional(),
      region: z.string().default("asia-south1"),
    },
    async ({ project_id, region }) => {
      try {
        const projectId = project_id || process.env.GCP_PROJECT_ID;
        if (!projectId) {
          return { content: [{ type: "text", text: "Missing GCP_PROJECT_ID." }] };
        }
        const token = await getGcpAccessToken();
        const res = await fetch(
          `https://run.googleapis.com/v2/projects/${projectId}/locations/${region}/services`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        const data = await res.json();
        return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: err.message }] };
      }
    }
  );

  return server;
}
