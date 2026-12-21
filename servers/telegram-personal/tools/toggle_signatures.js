import { z } from "zod";
import { Api, ok, getClient, safe } from "../lib.js";

export function register(server) {

  server.tool(
    "toggle_signatures",
    "Turn the author signature under channel posts on or off",
    {
      channel: z.string().describe("Username (@name) or numeric id of the channel"),
      enabled: z.boolean().default(true).describe("true shows the author, false hides it"),
    },
    safe(async ({ channel, enabled }) => {
      const client = await getClient();
      const entity = await client.getInputEntity(channel);
      await client.invoke(
        new Api.channels.ToggleSignatures({
          channel: entity,
          signatures_enabled: enabled,
          profiles_enabled: enabled,
        })
      );
      return { ok: true, channel, signatures: enabled };
    })
  );
}
