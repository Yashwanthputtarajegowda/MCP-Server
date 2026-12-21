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
    "update_my_profile",
    "Change your own first name, last name or bio",
    {
      first_name: z.string().optional().describe("New first name"),
      last_name: z.string().optional().describe("New last name"),
      about: z.string().optional().describe("New bio"),
    },
    safe(async ({ first_name, last_name, about }) => {
      const client = await getClient();
      const me = await client.getMe();
      await client.invoke(
        new Api.account.UpdateProfile({
          first_name: first_name !== undefined ? first_name : me.firstName,
          last_name: last_name !== undefined ? last_name : me.lastName,
          about: about !== undefined ? about : undefined,
        })
      );
      const updated = await client.getMe();
      return { ok: true, profile: person(updated) };
    })
  );
}
