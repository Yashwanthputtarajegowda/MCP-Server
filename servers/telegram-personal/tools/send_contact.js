import { z } from "zod";
import bigInt from "big-integer";
import { Api, safe, getClient, messageSummary } from "../lib.js";

export function register(server) {

  server.tool(
    "send_contact",
    "Send a phone contact card to a chat",
    {
      to: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      phone: z.string().min(3).describe("Phone number with country code"),
      first_name: z.string().min(1).describe("First name"),
      last_name: z.string().default("").describe("Last name"),
    },
    safe(async ({ to, phone, first_name, last_name }) => {
      const client = await getClient();
      const entity = await client.getEntity(to);
      const sent = await client.sendFile(entity, {
        file: new Api.InputMediaContact({ phoneNumber: phone, firstName: first_name, lastName: last_name, vcard: "" }),
      });
      return { ok: true, sent: messageSummary(sent) };
    })
  );
}
