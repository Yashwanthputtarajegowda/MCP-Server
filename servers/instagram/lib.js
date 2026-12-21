// Shared helpers for the Instagram tools.
import { z } from "zod";

export const GRAPH_BASE = "https://graph.facebook.com/v21.0";

export function getCredentials(account) {
  if (account === "yashwanth_puttarajegowda") {
    return {
      igId: process.env.IG_YASHWANTH_ID,
      token: process.env.IG_YASHWANTH_TOKEN || process.env.IG_ACCESS_TOKEN,
    };
  }
  return {
    igId: process.env.IG_GOWDRUVLOGS_ID,
    token: process.env.IG_GOWDRUVLOGS_TOKEN || process.env.IG_ACCESS_TOKEN,
  };
}

export function extractUsername(input) {
  const trimmed = input.trim().replace(/\/+$/, "");
  const urlMatch = trimmed.match(/instagram\.com\/([A-Za-z0-9._]+)/);
  if (urlMatch) return urlMatch[1];
  return trimmed.startsWith("@") ? trimmed.slice(1) : trimmed;
}

export async function waitForMediaContainer(containerId, token, maxAttempts = 15, delayMs = 3000) {
  for (let i = 0; i < maxAttempts; i++) {
    const res = await fetch(`${GRAPH_BASE}/${containerId}?fields=status_code,status&access_token=${token}`);
    const data = await res.json();
    if (data.status_code === "FINISHED") return data;
    if (data.status_code === "ERROR" || data.status_code === "EXPIRED") {
      throw new Error(`Media container processing failed: ${JSON.stringify(data)}`);
    }
    await new Promise((r) => setTimeout(r, delayMs));
  }
  throw new Error(`Media container ${containerId} timed out waiting for FINISHED status.`);
}

export const ok = (data) => ({
  content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
});
