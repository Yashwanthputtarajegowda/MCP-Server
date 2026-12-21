import { z } from "zod";
import bigInt from "big-integer";
import { Api, safe, getClient, messageSummary } from "../lib.js";

export function register(server) {

  server.tool(
    "send_location",
    "Send a location pin to a chat",
    {
      to: z.string().describe("Username (@name), phone, or numeric id of the chat"),
      latitude: z.number().min(-90).max(90).describe("Latitude"),
      longitude: z.number().min(-180).max(180).describe("Longitude"),
    },
    safe(async ({ to, latitude, longitude }) => {
      const client = await getClient();
      const entity = await client.getEntity(to);
      const sent = await client.sendFile(entity, {
        file: new Api.InputMediaGeoPoint({
          geo_point: new Api.InputGeoPoint({ lat: latitude, long: longitude }),
        }),
      });
      return { ok: true, sent: messageSummary(sent) };
    })
  );
}
