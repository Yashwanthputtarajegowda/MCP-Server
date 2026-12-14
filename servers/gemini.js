import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

const BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

// Strictly locked model/agent IDs — NO automatic fallback to lower-quality models
const ANTIGRAVITY_AGENT_ID = "antigravity-preview-09-2026";
const FLASH_LITE_MODEL_ID = "gemini-3.5-flash-lite";

function getApiKey() {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    throw new Error("Missing GEMINI_API_KEY in environment variables.");
  }
  return key.trim();
}

function extractInteractionText(data) {
  // Handle Interactions API `steps` array (trailing model_output steps)
  if (Array.isArray(data?.steps) && data.steps.length > 0) {
    const modelOutputs = data.steps.filter((s) => s.type === "model_output");
    const targetSteps = modelOutputs.length > 0 ? [modelOutputs[modelOutputs.length - 1]] : data.steps;
    const parts = [];
    for (const step of targetSteps) {
      if (typeof step.text === "string") {
        parts.push(step.text);
      } else if (Array.isArray(step.content)) {
        for (const item of step.content) {
          if (item?.type === "text" && typeof item.text === "string") {
            parts.push(item.text);
          }
        }
      }
    }
    if (parts.length > 0) return parts.join("\n\n");
  }

  // Fallback parser for `outputs` array format
  if (Array.isArray(data?.outputs) && data.outputs.length > 0) {
    const textItems = data.outputs
      .filter((o) => o?.type === "text" && typeof o.text === "string")
      .map((o) => o.text);
    if (textItems.length > 0) return textItems.join("\n\n");
  }

  if (typeof data?.output_text === "string" && data.output_text.trim()) {
    return data.output_text;
  }

  return JSON.stringify(data, null, 2);
}

const ok = (data) => ({
  content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
});

export function createGeminiServer() {
  const server = new McpServer({ name: "gemini-coding-mcp", version: "1.0.0" });

  // 1. Deep Coding Tool — Strictly locked to Antigravity (100 RPD / 100K TPM)
  server.tool(
    "antigravity_deep_coder",
    "Deep software engineering, architecture, and complex debugging locked strictly to Antigravity (antigravity-preview-09-2026, 100 RPD, 100K TPM). Never falls back to smaller models.",
    {
      task: z.string().min(1).describe("Detailed coding task, system architecture requirement, or debugging problem"),
      code_context: z.string().optional().describe("Relevant source code, stack trace, or configuration files"),
      previous_interaction_id: z.string().optional().describe("Optional previous Antigravity interaction ID for multi-turn continuation"),
      environment_id: z.string().optional().describe("Optional persistent Antigravity sandbox environment ID"),
    },
    async ({ task, code_context, previous_interaction_id, environment_id }) => {
      const apiKey = getApiKey();
      const fullInput = code_context
        ? `${task}\n\n--- CODE / CONTEXT ---\n${code_context}`
        : task;

      const payload = {
        agent: ANTIGRAVITY_AGENT_ID,
        input: fullInput,
        environment: environment_id || "remote",
        system_instruction:
          "You are an expert senior software engineer and system architect. Write complete, production-ready, bug-free code with clear explanations. Never truncate code or use placeholders.",
        ...(previous_interaction_id ? { previous_interaction_id } : {}),
      };

      const res = await fetch(`${BASE_URL}/interactions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        return ok({
          ok: false,
          locked_agent: ANTIGRAVITY_AGENT_ID,
          httpStatus: res.status,
          note:
            res.status === 429
              ? "Antigravity daily/minute quota (100 RPD / 60 RPM) reached. Locked mode: did NOT downgrade to another model."
              : "Antigravity API request failed.",
          error: data.error || data,
        });
      }

      return ok({
        ok: true,
        locked_agent: ANTIGRAVITY_AGENT_ID,
        quota_limit: "100 RPD / 60 RPM / 100K TPM",
        interaction_id: data.id || null,
        environment_id: data.environment_id || null,
        response: extractInteractionText(data),
      });
    }
  );

  // 2. Fast Large-File Coding Tool — Strictly locked to Gemini 3.5 Flash Lite (500 RPD / 250K TPM)
  server.tool(
    "flash_lite_fast_coder",
    "Fast large-file coding, refactoring, and log/codebase analysis locked strictly to Gemini 3.5 Flash Lite (gemini-3.5-flash-lite, 500 RPD, 250K TPM). Never falls back to other models.",
    {
      task: z.string().min(1).describe("Coding, refactoring, or large-file analysis instruction"),
      large_code_files: z.string().optional().describe("Large source code files, multi-file dumps, or logs (up to 250K TPM)"),
      thinking_level: z
        .enum(["HIGH", "MEDIUM", "LOW", "MINIMAL"])
        .default("HIGH")
        .describe("Reasoning depth for Gemini 3.5 Flash Lite (defaults to HIGH for coding accuracy)"),
    },
    async ({ task, large_code_files, thinking_level }) => {
      const apiKey = getApiKey();
      const fullPrompt = large_code_files
        ? `${task}\n\n--- SOURCE FILES / LOGS ---\n${large_code_files}`
        : task;

      const payload = {
        systemInstruction: {
          parts: [
            {
              text: "You are an expert full-stack software engineer. Analyze large code files accurately and output complete, clean, production-ready code without placeholders.",
            },
          ],
        },
        contents: [
          {
            role: "user",
            parts: [{ text: fullPrompt }],
          },
        ],
        generationConfig: {
          thinkingConfig: {
            thinkingLevel: thinking_level,
          },
          temperature: 0.2,
        },
      };

      const res = await fetch(
        `${BASE_URL}/models/${FLASH_LITE_MODEL_ID}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify(payload),
        }
      );

      const data = await res.json();
      if (!res.ok) {
        return ok({
          ok: false,
          locked_model: FLASH_LITE_MODEL_ID,
          httpStatus: res.status,
          note:
            res.status === 429
              ? "Gemini 3.5 Flash Lite quota (500 RPD / 15 RPM / 250K TPM) reached. Locked mode: did NOT switch to another model."
              : "Gemini 3.5 Flash Lite API request failed.",
          error: data.error || data,
        });
      }

      const parts = data?.candidates?.[0]?.content?.parts || [];
      const outputText = parts
        .filter((p) => !p.thought && typeof p.text === "string")
        .map((p) => p.text)
        .join("\n")
        .trim();

      return ok({
        ok: true,
        locked_model: FLASH_LITE_MODEL_ID,
        quota_limit: "500 RPD / 15 RPM / 250K TPM",
        thinking_level,
        usage: data.usageMetadata || null,
        response: outputText || JSON.stringify(data, null, 2),
      });
    }
  );

  return server;
}
