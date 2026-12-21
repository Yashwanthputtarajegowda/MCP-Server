import { z } from "zod";
import { Api, safe, getClient } from "../lib.js";

export function register(server) {

  server.tool(
    "delete_group",
    "Delete a group you own. This cannot be undone",
    { group: z.string().describe("Username (@name) or numeric id of the group") },
    safe(async ({ group }) => {
      const client = await getClient();
      const entity = await client.getInputEntity(group);
      await client.invoke(new Api.channels.DeleteChannel({ channel: entity }));
      return { ok: true, deleted: group };
    })
  );
}
