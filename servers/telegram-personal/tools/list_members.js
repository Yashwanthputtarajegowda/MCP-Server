import { z } from "zod";
import { Api, safe, getClient } from "../lib.js";

function person(u) {
  return {
    id: String(u.id),
    name: [u.firstName, u.lastName].filter(Boolean).join(" "),
    username: u.username || null,
  };
}

export function register(server) {

  server.tool(
    "list_members",
    "List the members of a group or channel",
    {
      chat: z.string().describe("Username (@name) or numeric id of the chat"),
      limit: z.number().int().min(1).max(200).default(50).describe("How many members"),
    },
    safe(async ({ chat, limit }) => {
      const client = await getClient();
      const entity = await client.getInputEntity(chat);
      const users = await client.getParticipants(entity, { limit });
      return { ok: true, count: users.length, members: users.map(person) };
    })
  );
}
