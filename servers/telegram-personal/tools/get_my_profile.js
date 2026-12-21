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
    "get_my_profile",
    "Read your own Telegram profile: name, username, phone",
    {},
    safe(async () => {
      const client = await getClient();
      const me = await client.getMe();
      return { ok: true, profile: person(me) };
    })
  );
}
