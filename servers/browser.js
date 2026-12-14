import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { chromium } from "playwright-core";
import { z } from "zod";

function getBrowserlessConfig() {
  const token = (process.env.BROWSERLESS_TOKEN || process.env.BROWSERLESS_API_KEY || "").trim();
  if (!token) {
    throw new Error(
      "Missing BROWSERLESS_TOKEN (or BROWSERLESS_API_KEY) in Render Environment Variables."
    );
  }
  const baseWs = (process.env.BROWSERLESS_WS_URL || "wss://production-lon.browserless.io")
    .trim()
    .replace(/\/+$/, "");
  return { token, baseWs };
}

function buildCdpUrl({ blockAds = true, timeoutMs = 60000, profileId } = {}) {
  const { token, baseWs } = getBrowserlessConfig();
  const url = new URL(baseWs);
  url.searchParams.set("token", token);
  if (blockAds) url.searchParams.set("blockAds", "true");
  if (timeoutMs) url.searchParams.set("timeout", String(timeoutMs));
  if (profileId) url.searchParams.set("profile", profileId);
  return url.toString();
}

function normalizeCookies(rawInput) {
  let parsed = rawInput;
  if (typeof rawInput === "string") {
    const trimmed = rawInput.trim();
    if (!trimmed) return [];
    parsed = JSON.parse(trimmed);
  }
  if (!Array.isArray(parsed)) return [];

  return parsed
    .filter((c) => c && typeof c.name === "string" && typeof c.value === "string" && (c.domain || c.url))
    .map((c) => {
      const sameSiteRaw = String(c.sameSite || "").toLowerCase();
      let sameSite = "Lax";
      if (sameSiteRaw === "strict") sameSite = "Strict";
      else if (sameSiteRaw === "none" || sameSiteRaw === "no_restriction") sameSite = "None";

      const cookie = {
        name: c.name,
        value: c.value,
        domain: c.domain,
        path: c.path || "/",
        httpOnly: Boolean(c.httpOnly),
        secure: c.secure !== undefined ? Boolean(c.secure) : sameSite === "None",
        sameSite,
      };
      if (typeof c.expires === "number" && c.expires > 0) {
        cookie.expires = Math.floor(c.expires);
      } else if (typeof c.expirationDate === "number" && c.expirationDate > 0) {
        cookie.expires = Math.floor(c.expirationDate);
      }
      return cookie;
    });
}

async function applyStoredCookies(context, extraCookiesJson) {
  const envCookies = process.env.BROWSER_COOKIES_JSON ? normalizeCookies(process.env.BROWSER_COOKIES_JSON) : [];
  const customCookies = extraCookiesJson ? normalizeCookies(extraCookiesJson) : [];
  const allCookies = [...envCookies, ...customCookies];
  if (allCookies.length > 0) {
    await context.addCookies(allCookies);
  }
  return allCookies.length;
}

async function extractInteractiveSnapshot(page, maxItems = 60) {
  return await page.evaluate((limit) => {
    const isVisible = (el) => {
      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.visibility !== "hidden" &&
        style.display !== "none"
      );
    };

    const selectors = [
      "a[href]",
      "button",
      "input",
      "textarea",
      "select",
      "[role='button']",
      "[role='link']",
      "[role='textbox']",
      "[contenteditable='true']",
    ];

    const nodes = Array.from(document.querySelectorAll(selectors.join(",")));
    const results = [];

    for (const el of nodes) {
      if (!isVisible(el)) continue;
      const tag = el.tagName.toLowerCase();
      const role = el.getAttribute("role") || tag;
      const ariaLabel = el.getAttribute("aria-label") || "";
      const placeholder = el.getAttribute("placeholder") || "";
      const nameAttr = el.getAttribute("name") || "";
      const idAttr = el.id ? `#${el.id}` : "";
      const text = (el.innerText || el.value || "").replace(/\s+/g, " ").trim().slice(0, 80);

      if (!text && !ariaLabel && !placeholder && !idAttr && !nameAttr) continue;

      results.push({
        role,
        text: text || undefined,
        aria_label: ariaLabel || undefined,
        placeholder: placeholder || undefined,
        selector_hint: idAttr || (nameAttr ? `${tag}[name="${nameAttr}"]` : ariaLabel ? `[aria-label="${ariaLabel}"]` : undefined),
      });

      if (results.length >= limit) break;
    }

    return results;
  }, maxItems);
}

const ok = (data) => ({
  content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
});

const ActionStepSchema = z.object({
  action: z
    .enum([
      "goto",
      "wait",
      "click_text",
      "click_selector",
      "click_aria",
      "fill",
      "type",
      "press",
      "select_option",
      "scroll",
      "extract_text",
      "inspect_elements",
      "screenshot",
    ])
    .describe("Browser action to execute"),
  url: z.string().optional().describe("Target URL for goto"),
  selector: z.string().optional().describe("CSS selector for click_selector, fill, type, press, select_option, or extract_text"),
  text: z.string().optional().describe("Visible text/label for click_text or click_aria, OR input value for fill/type/select_option"),
  key: z.string().optional().describe("Keyboard key for press (e.g. Enter, Tab, Escape)"),
  ms: z.number().optional().describe("Milliseconds to wait (max 15000)"),
  direction: z.enum(["down", "up", "bottom", "top"]).optional().describe("Scroll direction"),
  exact: z.boolean().optional().default(false).describe("Whether text match should be exact"),
});

export function createBrowserServer() {
  const server = new McpServer({ name: "playwright-browserless-mcp", version: "1.0.0" });

  // 1. Check Browserless Connection & Config
  server.tool(
    "browser_check_status",
    "Verify Browserless cloud browser connection, endpoint region, and stored cookie count without wasting units.",
    {},
    async () => {
      try {
        const { baseWs } = getBrowserlessConfig();
        const storedCookies = process.env.BROWSER_COOKIES_JSON
          ? normalizeCookies(process.env.BROWSER_COOKIES_JSON).length
          : 0;
        const cdpUrl = buildCdpUrl({ timeoutMs: 15000 });
        const browser = await chromium.connectOverCDP(cdpUrl, { timeout: 15000 });
        try {
          const version = browser.version();
          return ok({
            ok: true,
            status: "connected",
            endpoint: baseWs,
            chromium_version: version,
            stored_cookies_count: storedCookies,
            note: "Browserless cloud connection is live and ready for 24/7 automation.",
          });
        } finally {
          await browser.close().catch(() => {});
        }
      } catch (err) {
        return ok({
          ok: false,
          status: "error",
          error: err.message,
          setup_hint: "Add BROWSERLESS_TOKEN in Render Environment Variables.",
        });
      }
    }
  );

  // 2. Inspect Page (Text + Interactive Buttons/Inputs) in 1 single session
  server.tool(
    "browser_inspect_page",
    "Open a webpage in remote Chromium, read its visible text, and list all clickable buttons, links, and form inputs in one fast session.",
    {
      url: z.string().url().describe("Full URL to open"),
      wait_ms: z.number().min(0).max(10000).default(1500).describe("Extra wait after page load for dynamic JS"),
      cookies_json: z.string().optional().describe("Optional JSON array of cookies for authenticated pages"),
      profile_id: z.string().optional().describe("Optional Browserless persistent profile ID"),
    },
    async ({ url, wait_ms, cookies_json, profile_id }) => {
      const cdpUrl = buildCdpUrl({ timeoutMs: 45000, profileId: profile_id });
      const browser = await chromium.connectOverCDP(cdpUrl, { timeout: 20000 });
      try {
        const context = browser.contexts()[0] || (await browser.newContext());
        const cookiesApplied = await applyStoredCookies(context, cookies_json);
        const page = context.pages()[0] || (await context.newPage());

        await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25000 });
        if (wait_ms > 0) await page.waitForTimeout(wait_ms);

        const title = await page.title();
        const finalUrl = page.url();
        const textPreview = await page.evaluate(() =>
          (document.body?.innerText || "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 6000)
        );
        const elements = await extractInteractiveSnapshot(page, 60);

        return ok({
          ok: true,
          title,
          url: finalUrl,
          cookies_applied: cookiesApplied,
          interactive_elements: elements,
          page_text_preview: textPreview,
        });
      } finally {
        await browser.close().catch(() => {});
      }
    }
  );

  // 3. Multi-Step Browser Workflow (Executes ALL clicks, form fills, and checks in ONE single Browserless session)
  server.tool(
    "browser_run_workflow",
    "Execute a complete multi-step browser automation workflow (navigate, click buttons, fill forms, press keys, extract text, take screenshot) inside a SINGLE cloud browser session to save free units.",
    {
      start_url: z.string().url().optional().describe("Initial URL to open before running steps"),
      steps: z.array(ActionStepSchema).min(1).max(25).describe("Ordered list of actions to perform in the same browser session"),
      cookies_json: z.string().optional().describe("Optional JSON array of cookies to inject before navigation"),
      profile_id: z.string().optional().describe("Optional Browserless persistent profile ID"),
      include_final_elements: z.boolean().default(true).describe("Return interactive buttons/inputs visible after final step"),
    },
    async ({ start_url, steps, cookies_json, profile_id, include_final_elements }) => {
      const cdpUrl = buildCdpUrl({ timeoutMs: 90000, profileId: profile_id });
      const browser = await chromium.connectOverCDP(cdpUrl, { timeout: 20000 });
      const stepLogs = [];
      let screenshotBase64 = null;

      try {
        const context = browser.contexts()[0] || (await browser.newContext());
        const cookiesApplied = await applyStoredCookies(context, cookies_json);
        const page = context.pages()[0] || (await context.newPage());

        if (start_url) {
          await page.goto(start_url, { waitUntil: "domcontentloaded", timeout: 25000 });
          stepLogs.push({ step: 0, action: "goto", url: start_url, status: "ok" });
        }

        for (let i = 0; i < steps.length; i++) {
          const s = steps[i];
          const stepNum = i + 1;
          try {
            switch (s.action) {
              case "goto": {
                if (!s.url) throw new Error("url is required for goto");
                await page.goto(s.url, { waitUntil: "domcontentloaded", timeout: 25000 });
                stepLogs.push({ step: stepNum, action: "goto", url: page.url(), status: "ok" });
                break;
              }
              case "wait": {
                const delay = Math.min(Math.max(s.ms || 1000, 100), 15000);
                await page.waitForTimeout(delay);
                stepLogs.push({ step: stepNum, action: "wait", ms: delay, status: "ok" });
                break;
              }
              case "click_text": {
                if (!s.text) throw new Error("text is required for click_text");
                await page.getByText(s.text, { exact: Boolean(s.exact) }).first().click({ timeout: 10000 });
                stepLogs.push({ step: stepNum, action: "click_text", text: s.text, status: "ok" });
                break;
              }
              case "click_aria": {
                if (!s.text) throw new Error("text (aria-label) is required for click_aria");
                await page.getByLabel(s.text, { exact: Boolean(s.exact) }).first().click({ timeout: 10000 });
                stepLogs.push({ step: stepNum, action: "click_aria", text: s.text, status: "ok" });
                break;
              }
              case "click_selector": {
                if (!s.selector) throw new Error("selector is required for click_selector");
                await page.locator(s.selector).first().click({ timeout: 10000 });
                stepLogs.push({ step: stepNum, action: "click_selector", selector: s.selector, status: "ok" });
                break;
              }
              case "fill": {
                if (!s.selector || s.text === undefined) throw new Error("selector and text are required for fill");
                await page.locator(s.selector).first().fill(s.text, { timeout: 10000 });
                stepLogs.push({ step: stepNum, action: "fill", selector: s.selector, status: "ok" });
                break;
              }
              case "type": {
                if (!s.selector || s.text === undefined) throw new Error("selector and text are required for type");
                await page.locator(s.selector).first().click({ timeout: 10000 });
                await page.keyboard.type(s.text, { delay: 25 });
                stepLogs.push({ step: stepNum, action: "type", selector: s.selector, status: "ok" });
                break;
              }
              case "press": {
                const keyToPress = s.key || "Enter";
                if (s.selector) {
                  await page.locator(s.selector).first().press(keyToPress, { timeout: 10000 });
                } else {
                  await page.keyboard.press(keyToPress);
                }
                stepLogs.push({ step: stepNum, action: "press", key: keyToPress, status: "ok" });
                break;
              }
              case "select_option": {
                if (!s.selector || !s.text) throw new Error("selector and text/value are required for select_option");
                await page.locator(s.selector).first().selectOption(s.text, { timeout: 10000 });
                stepLogs.push({ step: stepNum, action: "select_option", selector: s.selector, value: s.text, status: "ok" });
                break;
              }
              case "scroll": {
                const dir = s.direction || "down";
                await page.evaluate((d) => {
                  if (d === "bottom") window.scrollTo(0, document.body.scrollHeight);
                  else if (d === "top") window.scrollTo(0, 0);
                  else if (d === "up") window.scrollBy(0, -600);
                  else window.scrollBy(0, 600);
                }, dir);
                stepLogs.push({ step: stepNum, action: "scroll", direction: dir, status: "ok" });
                break;
              }
              case "extract_text": {
                const extracted = s.selector
                  ? await page.locator(s.selector).first().innerText({ timeout: 10000 })
                  : await page.evaluate(() => (document.body?.innerText || "").trim().slice(0, 5000));
                stepLogs.push({ step: stepNum, action: "extract_text", text: extracted.slice(0, 5000), status: "ok" });
                break;
              }
              case "inspect_elements": {
                const snapshot = await extractInteractiveSnapshot(page, 50);
                stepLogs.push({ step: stepNum, action: "inspect_elements", elements: snapshot, status: "ok" });
                break;
              }
              case "screenshot": {
                const buf = await page.screenshot({ type: "jpeg", quality: 65, fullPage: false });
                screenshotBase64 = buf.toString("base64");
                stepLogs.push({ step: stepNum, action: "screenshot", bytes: buf.length, status: "ok" });
                break;
              }
            }
          } catch (stepErr) {
            stepLogs.push({
              step: stepNum,
              action: s.action,
              status: "failed",
              error: stepErr.message,
            });
            break;
          }
        }

        const finalTitle = await page.title().catch(() => "");
        const finalUrl = page.url();
        const finalText = await page
          .evaluate(() => (document.body?.innerText || "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 4000))
          .catch(() => "");
        const finalElements = include_final_elements ? await extractInteractiveSnapshot(page, 40).catch(() => []) : undefined;

        return ok({
          ok: true,
          cookies_applied: cookiesApplied,
          final_title: finalTitle,
          final_url: finalUrl,
          steps_executed: stepLogs,
          final_page_text: finalText,
          ...(finalElements ? { final_interactive_elements: finalElements } : {}),
          ...(screenshotBase64 ? { screenshot_jpeg_base64: screenshotBase64 } : {}),
        });
      } finally {
        await browser.close().catch(() => {});
      }
    }
  );

  return server;
}
