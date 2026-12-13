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

  const params = new URLSearchParams({
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "refresh_token",
  });

  const res = await fetch(`${accountsDomain}/oauth/v2/token`, {
    method: "POST",
    body: params,
  });
  const data = await res.json();
  if (!data.access_token) {
    throw new Error(`Zoho token refresh failed: ${JSON.stringify(data)}`);
  }
  return data.access_token;
}

export function createZohoServer() {
  const server = new McpServer({
    name: "zoho-mcp",
    version: "1.0.0",
  });

  server.tool(
    "list_emails",
    "List recent emails from Zoho Mail inbox",
    {
      limit: z.number().min(1).max(50).default(10),
    },
    async ({ limit }) => {
      try {
        const token = await getZohoAccessToken();
        const mailDomain = process.env.ZOHO_MAIL_DOMAIN || "https://mail.zoho.in";
        let accountId = process.env.ZOHO_ACCOUNT_ID;

        if (!accountId) {
          const accRes = await fetch(`${mailDomain}/api/accounts`, {
            headers: { Authorization: `Zoho-oauthtoken ${token}` },
          });
          const accData = await accRes.json();
          accountId = accData?.data?.[0]?.accountId;
        }

        if (!accountId) {
          return { content: [{ type: "text", text: "Could not resolve Zoho Mail accountId." }] };
        }

        const res = await fetch(
          `${mailDomain}/api/accounts/${accountId}/messages/view?limit=${limit}`,
          { headers: { Authorization: `Zoho-oauthtoken ${token}` } }
        );
        const data = await res.json();
        return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: err.message }] };
      }
    }
  );

  server.tool(
    "send_email",
    "Send an email via Zoho Mail",
    {
      to_address: z.string().email(),
      subject: z.string(),
      content: z.string(),
    },
    async ({ to_address, subject, content }) => {
      try {
        const token = await getZohoAccessToken();
        const mailDomain = process.env.ZOHO_MAIL_DOMAIN || "https://mail.zoho.in";
        let accountId = process.env.ZOHO_ACCOUNT_ID;
        let fromAddress = process.env.ZOHO_FROM_EMAIL;

        if (!accountId || !fromAddress) {
          const accRes = await fetch(`${mailDomain}/api/accounts`, {
            headers: { Authorization: `Zoho-oauthtoken ${token}` },
          });
          const accData = await accRes.json();
          accountId = accountId || accData?.data?.[0]?.accountId;
          fromAddress = fromAddress || accData?.data?.[0]?.primaryEmailAddress;
        }

        const res = await fetch(`${mailDomain}/api/accounts/${accountId}/messages`, {
          method: "POST",
          headers: {
            Authorization: `Zoho-oauthtoken ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            fromAddress,
            toAddress: to_address,
            subject,
            content,
          }),
        });
        const data = await res.json();
        return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: err.message }] };
      }
    }
  );

  server.tool(
    "list_drive_files",
    "List files inside a Zoho WorkDrive folder",
    {
      folder_id: z.string().describe("Zoho WorkDrive Folder ID"),
    },
    async ({ folder_id }) => {
      try {
        const token = await getZohoAccessToken();
        const driveDomain = process.env.ZOHO_DRIVE_DOMAIN || "https://workdrive.zoho.in";
        const res = await fetch(`${driveDomain}/api/v1/files/${folder_id}/files`, {
          headers: {
            Authorization: `Zoho-oauthtoken ${token}`,
            Accept: "application/vnd.api+json",
          },
        });
        const data = await res.json();
        return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text", text: err.message }] };
      }
    }
  );

  return server;
}
