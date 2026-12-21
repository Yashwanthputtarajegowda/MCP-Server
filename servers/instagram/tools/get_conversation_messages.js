import { z } from "zod";
import { GRAPH_BASE, getCredentials, ok } from "../lib.js";

export function register(server) {

  server.tool(
    "get_conversation_messages",
    "Read the messages of one DM conversation",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs").describe("Which connected account"),
      conversation_id: z.string().describe("The conversation id"),
      limit: z.number().int().min(1).max(100).default(25).describe("How many messages"),
    },
    async ({ account, conversation_id, limit }) => {
      const { token } = getCredentials(account);
      if (!token) return ok({ error: `${account} is not configured` });
      const fields = `messages.limit(${limit}){id,from,message,created_time}`;
      const url = `${GRAPH_BASE}/${conversation_id}?fields=${fields}&access_token=${token}`;
      return ok({ account, conversation_id, data: await (await fetch(url)).json() });
    }
  );
}
