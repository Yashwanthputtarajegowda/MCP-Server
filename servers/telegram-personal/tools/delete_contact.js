import { z } from "zod";
import { Api, safe, getClient } from "../lib.js";

function person(u) {
  return {
    id: String(u.id),
    name: [u.firstName, u.lastName].filter(Boolean).join(" "),
    username: u.username || null,
    phone: u.phone || null,
    about: u.status && u.status.className === "UserStatusOffline" ? "offline" : undefined,
  };
}

export function register(server) {

  server.tool(
    "delete_contact",
    "Remove someone from your contacts",
    { user: z.string().describe("Username (@name) or numeric id") },
    safe(async ({ user }) => {
      const client = await getClient();
      const id = await client.getInputEntity(user);
      await client.invoke(new Api.contacts.DeleteContacts({ id: [id] }));
      return { ok: true, user, deleted: true };
    })
  );
}
