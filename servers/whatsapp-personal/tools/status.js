import { connectionInfo, exportSession } from "../lib.js";

export function register(server) {
  server.tool(
    "whatsapp_status",
    "Show whether the WhatsApp session is linked, plus the session blob to put in WHATSAPP_SESSION once it is",
    {},
    async () => {
      const info = connectionInfo();
      const session = info.state === "open" ? await exportSession() : null;
      return {
        content: [{
          type: "text",
          text: JSON.stringify({ ok: true, ...info, session_blob: session }, null, 2),
        }],
      };
    }
  );
}
