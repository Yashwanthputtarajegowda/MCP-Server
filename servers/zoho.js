import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

async function getZohoAccessToken() {
  const clientId = process.env.ZOHO_CLIENT_ID;
  const clientSecret = process.env.ZOHO_CLIENT_SECRET;
  const refreshToken = process.env.ZOHO_REFRESH_TOKEN;
  const accountsDomain = process.env.ZOHO_ACCOUNTS_DOMAIN || "https://accounts.zoho.in";
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error("Missing ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET, or ZOHO_REFRESH_TOKEN.");
  }
  const res = await fetch(`${accountsDomain}/oauth/v2/token`, {
    method: "POST",
    body: new URLSearchParams({ refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret, grant_type: "refresh_token" }),
  });
  const data = await res.json();
  if (!data.access_token) throw new Error(`Zoho OAuth failed: ${JSON.stringify(data)}`);
  return data.access_token;
}

async function resolveMailAccount(token, mailDomain) {
  if (process.env.ZOHO_ACCOUNT_ID && process.env.ZOHO_FROM_EMAIL) {
    return { accountId: process.env.ZOHO_ACCOUNT_ID, fromAddress: process.env.ZOHO_FROM_EMAIL };
  }
  const res = await fetch(`${mailDomain}/api/accounts`, { headers: { Authorization: `Zoho-oauthtoken ${token}` } });
  const data = await res.json();
  const acc = data?.data?.[0];
  return {
    accountId: process.env.ZOHO_ACCOUNT_ID || acc?.accountId,
    fromAddress: process.env.ZOHO_FROM_EMAIL || acc?.primaryEmailAddress,
  };
}

const ok = (data) => ({ content: [{ type: "text", text: JSON.stringify(data, null, 2) }] });

export function createZohoServer() {
  const server = new McpServer({ name: "zoho-mcp", version: "2.0.0" });
  const mailDomain = () => process.env.ZOHO_MAIL_DOMAIN || "https://mail.zoho.in";
  const driveDomain = () => process.env.ZOHO_DRIVE_DOMAIN || "https://workdrive.zoho.in";

  server.tool("list_emails", "List recent emails from Zoho Mail", {
    limit: z.number().min(1).max(50).default(15),
    folder_id: z.string().optional(),
  }, async ({ limit, folder_id }) => {
    const token = await getZohoAccessToken();
    const { accountId } = await resolveMailAccount(token, mailDomain());
    const folderParam = folder_id ? `&folderId=${folder_id}` : "";
    const res = await fetch(`${mailDomain()}/api/accounts/${accountId}/messages/view?limit=${limit}${folderParam}`, {
      headers: { Authorization: `Zoho-oauthtoken ${token}` },
    });
    return ok(await res.json());
  });

  server.tool("search_emails", "Search Zoho Mail messages by query", {
    search_key: z.string(),
    limit: z.number().default(15),
  }, async ({ search_key, limit }) => {
    const token = await getZohoAccessToken();
    const { accountId } = await resolveMailAccount(token, mailDomain());
    const res = await fetch(`${mailDomain()}/api/accounts/${accountId}/messages/search?searchKey=${encodeURIComponent(search_key)}&limit=${limit}`, {
      headers: { Authorization: `Zoho-oauthtoken ${token}` },
    });
    return ok(await res.json());
  });

  server.tool("get_email_content", "Read full body content of a specific Zoho Mail message", {
    folder_id: z.string(),
    message_id: z.string(),
  }, async ({ folder_id, message_id }) => {
    const token = await getZohoAccessToken();
    const { accountId } = await resolveMailAccount(token, mailDomain());
    const res = await fetch(`${mailDomain()}/api/accounts/${accountId}/folders/${folder_id}/messages/${message_id}/content`, {
      headers: { Authorization: `Zoho-oauthtoken ${token}` },
    });
    return ok(await res.json());
  });

  server.tool("send_email", "Send an email via Zoho Mail", {
    to_address: z.string().email(),
    subject: z.string(),
    content: z.string(),
  }, async ({ to_address, subject, content }) => {
    const token = await getZohoAccessToken();
    const { accountId, fromAddress } = await resolveMailAccount(token, mailDomain());
    const res = await fetch(`${mailDomain()}/api/accounts/${accountId}/messages`, {
      method: "POST",
      headers: { Authorization: `Zoho-oauthtoken ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ fromAddress, toAddress: to_address, subject, content }),
    });
    return ok(await res.json());
  });

  server.tool("list_mail_folders", "List all folders in Zoho Mail", {}, async () => {
    const token = await getZohoAccessToken();
    const { accountId } = await resolveMailAccount(token, mailDomain());
    const res = await fetch(`${mailDomain()}/api/accounts/${accountId}/folders`, {
      headers: { Authorization: `Zoho-oauthtoken ${token}` },
    });
    return ok(await res.json());
  });

  server.tool("list_drive_files", "List files inside a Zoho WorkDrive folder", {
    folder_id: z.string(),
  }, async ({ folder_id }) => {
    const token = await getZohoAccessToken();
    const res = await fetch(`${driveDomain()}/api/v1/files/${folder_id}/files`, {
      headers: { Authorization: `Zoho-oauthtoken ${token}`, Accept: "application/vnd.api+json" },
    });
    return ok(await res.json());
  });

  server.tool("create_drive_folder", "Create a new folder inside Zoho WorkDrive", {
    parent_folder_id: z.string(),
    name: z.string(),
  }, async ({ parent_folder_id, name }) => {
    const token = await getZohoAccessToken();
    const res = await fetch(`${driveDomain()}/api/v1/files`, {
      method: "POST",
      headers: { Authorization: `Zoho-oauthtoken ${token}`, "Content-Type": "application/vnd.api+json" },
      body: JSON.stringify({ data: { attributes: { name, parent_id: parent_folder_id }, type: "files" } }),
    });
    return ok(await res.json());
  });

  return server;
}
