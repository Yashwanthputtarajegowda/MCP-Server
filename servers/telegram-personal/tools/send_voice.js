import { z } from "zod";
import bigInt from "big-integer";
import { Api, safe, getClient, messageSummary } from "../lib.js";

export function register(server) {

  server.tool(
    "send_voice",
    "Send a voice message from a public URL or a path on the server",
    {
      to: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      file: z.string().min(1).describe("Public https URL or absolute path to an audio file"),
      seconds: z.number().int().min(0).default(0).describe("Length in seconds, if known"),
    },
    safe(async ({ to, file, seconds }) => {
      const client = await getClient();
      const entity = await client.getEntity(to);
      const sent = await client.sendFile(entity, {
        file,
        attributes: [new Api.DocumentAttributeAudio({ voice: true, duration: seconds })],
      });
      return { ok: true, sent: messageSummary(sent) };
    })
  );
}
