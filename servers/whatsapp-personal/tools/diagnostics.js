import { diagnostics } from "../lib.js";

export function register(server) {
  server.tool(
    "whatsapp_diagnostics",
    "Show why the WhatsApp connection is failing: node and library versions, session present or not, state, and the last error with its status code",
    {},
    async () => ({
      content: [{ type: "text", text: JSON.stringify(await diagnostics(), null, 2) }],
    })
  );
}
