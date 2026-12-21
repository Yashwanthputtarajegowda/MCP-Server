import { z } from "zod";
import { Api, safe, getClient } from "../lib.js";

export function register(server) {

  server.tool(
    "set_slow_mode",
    "Set the slow mode of a group: seconds between messages per member, 0 turns it off",
    {
      group: z.string().describe("Username (@name) or numeric id of the group"),
      seconds: z.number().int().min(0).max(86400).default(0).describe("0, 10, 30, 60, 300, 900, 3600 or 86400"),
    },
    safe(async ({ group, seconds }) => {
      const client = await getClient();
      const entity = await client.getInputEntity(group);
      await client.invoke(new Api.channels.ToggleSlowMode({ channel: entity, seconds }));
      return { ok: true, group, slow_mode_seconds: seconds };
    })
  );
}
