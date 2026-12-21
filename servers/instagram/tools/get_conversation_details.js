import { z } from "zod";
import { GRAPH_BASE, getCredentials, ok } from "../lib.js";

export function register(server) {

  server.tool(
    "get_conversation_details",
    "Participants and message count of one DM conversation",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs").describe("Which connected account"),
      conversation_id: z.string().describe("The conversation id"),
    },
    async ({ account, conversation_id }) => {
      const { token } = getCredentials(account);
      if (!token) return ok({ error: `${account} is not configured` });
      const url = `${GRAPH_BASE}/${conversation_id}?fields=participants,message_count,updated_time&access_token=${token}`;
      return ok({ account, conversation_id, data: await (await fetch(url)).json() });
    }
  );
}
