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
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "refresh_token",
    }),
  });
  const data = await res.json();
  if (!data.access_token) throw new Error(`Zoho OAuth failed: ${JSON.stringify(data)}`);
  return data.access_token;
}

async function resolveMailAccount(token, mailDomain) {
  if (process.env.ZOHO_ACCOUNT_ID && process.env.ZOHO_FROM_EMAIL) {
    return { accountId: process.env.ZOHO_ACCOUNT_ID, fromAddress: process.env.ZOHO_FROM_EMAIL };
  }
  const res = await fetch(`${mailDomain}/api/accounts`, {
    headers: { Authorization: `Zoho-oauthtoken ${token}` },
  });
  const data = await res.json();
  const acc = data?.data?.[0];
  return {
    accountId: process.env.ZOHO_ACCOUNT_ID || acc?.accountId,
    fromAddress: process.env.ZOHO_FROM_EMAIL || acc?.primaryEmailAddress,
  };
}

const ok = (data) => ({ content: [{ type: "text", text: JSON.stringify(data, null, 2) }] });

export function createZohoServer() {
  const server = new McpServer({ name: "zoho-mcp", version: "3.0.0" });
  const mailDomain = () => process.env.ZOHO_MAIL_DOMAIN || "https://mail.zoho.in";
  const driveDomain = () => process.env.ZOHO_DRIVE_DOMAIN || "https://workdrive.zoho.in";

  // --- Zoho Mail Tools ---
  server.tool("list_mail_folders", "List all folders in Zoho Mail (Inbox, Sent, Drafts, Trash, etc.)", {}, async () => {
    const token = await getZohoAccessToken();
    const { accountId } = await resolveMailAccount(token, mailDomain());
    const res = await fetch(`${mailDomain()}/api/accounts/${accountId}/folders`, {
      headers: { Authorization: `Zoho-oauthtoken ${token}` },
    });
    return ok(await res.json());
  });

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

  server.tool("send_email", "Send an email via Zoho Mail (supports CC, BCC, and HTML/plaintext format)", {
    to_address: z.string().email(),
    subject: z.string(),
    content: z.string(),
    cc_address: z.string().optional(),
    bcc_address: z.string().optional(),
    mail_format: z.enum(["html", "plaintext"]).default("html"),
  }, async ({ to_address, subject, content, cc_address, bcc_address, mail_format }) => {
    const token = await getZohoAccessToken();
    const { accountId, fromAddress } = await resolveMailAccount(token, mailDomain());
    const res = await fetch(`${mailDomain()}/api/accounts/${accountId}/messages`, {
      method: "POST",
      headers: { Authorization: `Zoho-oauthtoken ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        fromAddress,
        toAddress: to_address,
        subject,
        content,
        mailFormat: mail_format,
        ...(cc_address ? { ccAddress: cc_address } : {}),
        ...(bcc_address ? { bccAddress: bcc_address } : {}),
      }),
    });
    return ok(await res.json());
  });

  server.tool("reply_email", "Reply directly to an existing Zoho Mail message thread", {
    message_id: z.string(),
    to_address: z.string().email(),
    subject: z.string(),
    content: z.string(),
    mail_format: z.enum(["html", "plaintext"]).default("html"),
  }, async ({ message_id, to_address, subject, content, mail_format }) => {
    const token = await getZohoAccessToken();
    const { accountId, fromAddress } = await resolveMailAccount(token, mailDomain());
    const res = await fetch(`${mailDomain()}/api/accounts/${accountId}/messages/${message_id}`, {
      method: "POST",
      headers: { Authorization: `Zoho-oauthtoken ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "reply",
        fromAddress,
        toAddress: to_address,
        subject,
        content,
        mailFormat: mail_format,
      }),
    });
    return ok(await res.json());
  });

  server.tool("mark_email_read_status", "Mark one or more Zoho Mail messages as read or unread", {
    message_ids: z.array(z.string()).min(1),
    mode: z.enum(["markAsRead", "markAsUnread"]).default("markAsRead"),
  }, async ({ message_ids, mode }) => {
    const token = await getZohoAccessToken();
    const { accountId } = await resolveMailAccount(token, mailDomain());
    const res = await fetch(`${mailDomain()}/api/accounts/${accountId}/updatemessage`, {
      method: "PUT",
      headers: { Authorization: `Zoho-oauthtoken ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ mode, messageId: message_ids }),
    });
    return ok(await res.json());
  });

  server.tool("delete_email", "Move a Zoho Mail message to trash or permanently delete it", {
    folder_id: z.string(),
    message_id: z.string(),
  }, async ({ folder_id, message_id }) => {
    const token = await getZohoAccessToken();
    const { accountId } = await resolveMailAccount(token, mailDomain());
    const res = await fetch(`${mailDomain()}/api/accounts/${accountId}/folders/${folder_id}/messages/${message_id}`, {
      method: "DELETE",
      headers: { Authorization: `Zoho-oauthtoken ${token}` },
    });
    return ok(await res.json());
  });

  // --- Zoho WorkDrive Tools ---
  server.tool("list_workdrive_workspaces", "List Zoho WorkDrive teams and root workspaces to find folder IDs", {}, async () => {
    const token = await getZohoAccessToken();
    const userRes = await fetch(`${driveDomain()}/api/v1/users/me`, {
      headers: { Authorization: `Zoho-oauthtoken ${token}`, Accept: "application/vnd.api+json" },
    });
    const userData = await userRes.json();
    const userId = userData?.data?.id;
    if (!userId) return ok(userData);
    const wsRes = await fetch(`${driveDomain()}/api/v1/users/${userId}/workspaces`, {
      headers: { Authorization: `Zoho-oauthtoken ${token}`, Accept: "application/vnd.api+json" },
    });
    return ok({ user: userData.data, workspaces: await wsRes.json() });
  });

  server.tool("list_drive_files", "List files and folders inside a Zoho WorkDrive folder", {
    folder_id: z.string(),
  }, async ({ folder_id }) => {
    const token = await getZohoAccessToken();
    const res = await fetch(`${driveDomain()}/api/v1/files/${folder_id}/files`, {
      headers: { Authorization: `Zoho-oauthtoken ${token}`, Accept: "application/vnd.api+json" },
    });
    return ok(await res.json());
  });

  server.tool("search_drive_files", "Search files and folders across Zoho WorkDrive by name", {
    team_id: z.string().describe("Team ID from list_workdrive_workspaces"),
    query: z.string(),
  }, async ({ team_id, query }) => {
    const token = await getZohoAccessToken();
    const res = await fetch(`${driveDomain()}/api/v1/teams/${team_id}/records?search[name]=${encodeURIComponent(query)}`, {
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

  server.tool("upload_text_file", "Create and upload a text/markdown/JSON file into a Zoho WorkDrive folder", {
    parent_folder_id: z.string(),
    filename: z.string().describe("File name with extension e.g. notes.txt or config.json"),
    content: z.string(),
  }, async ({ parent_folder_id, filename, content }) => {
    const token = await getZohoAccessToken();
    const form = new FormData();
    form.append("content", new Blob([content], { type: "text/plain" }), filename);
    form.append("parent_id", parent_folder_id);
    form.append("override-name-exist", "true");

    const res = await fetch(`${driveDomain()}/api/v1/upload`, {
      method: "POST",
      headers: { Authorization: `Zoho-oauthtoken ${token}` },
      body: form,
    });
    return ok(await res.json());
  });

  server.tool("create_share_link", "Generate an external share link for a Zoho WorkDrive file or folder", {
    resource_id: z.string().describe("File or Folder ID"),
    link_name: z.string().default("Public Share Link"),
    allow_download: z.boolean().default(true),
  }, async ({ resource_id, link_name, allow_download }) => {
    const token = await getZohoAccessToken();
    const res = await fetch(`${driveDomain()}/api/v1/links`, {
      method: "POST",
      headers: { Authorization: `Zoho-oauthtoken ${token}`, "Content-Type": "application/vnd.api+json" },
      body: JSON.stringify({
        data: {
          attributes: {
            resource_id,
            link_name,
            request_user_data: false,
            allow_download,
            role_id: "34",
          },
          type: "links",
        },
      }),
    });
    return ok(await res.json());
  });

  server.tool("delete_drive_file", "Move a Zoho WorkDrive file or folder to trash", {
    resource_id: z.string(),
  }, async ({ resource_id }) => {
    const token = await getZohoAccessToken();
    const res = await fetch(`${driveDomain()}/api/v1/files/${resource_id}`, {
      method: "PATCH",
      headers: { Authorization: `Zoho-oauthtoken ${token}`, "Content-Type": "application/vnd.api+json" },
      body: JSON.stringify({ data: { attributes: { status: "51" }, type: "files" } }),
    });
    return ok(await res.json());
  });

  return server;
}
