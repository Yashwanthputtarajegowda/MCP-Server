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
    "add_contact",
    "Add someone to your contacts",
    {
      user: z.string().describe("Username (@name) or numeric id"),
      first_name: z.string().min(1).describe("Name to save"),
      last_name: z.string().default("").describe("Optional last name"),
      phone: z.string().default("").describe("Optional phone number"),
    },
    safe(async ({ user, first_name, last_name, phone }) => {
      const client = await getClient();
      const id = await client.getInputEntity(user);
      await client.invoke(
        new Api.contacts.AddContact({ id, firstName: first_name, lastName: last_name, phone })
      );
      return { ok: true, user, added: true };
    })
  );
}
