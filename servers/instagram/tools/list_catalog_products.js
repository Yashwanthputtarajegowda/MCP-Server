import { z } from "zod";
import { GRAPH_BASE, getCredentials, ok, waitForMediaContainer } from "../lib.js";

export function register(server) {

  server.tool(
    "list_catalog_products",
    "Products in the connected commerce catalog, if the account has one",
    {
      account: z.enum(["gowdruvlogs", "yashwanth_puttarajegowda"]).default("gowdruvlogs").describe("Which connected account"),
      catalog_id: z.string().describe("The catalog id from Commerce Manager"),
      limit: z.number().int().min(1).max(100).default(25).describe("How many products"),
    },
    async ({ account, catalog_id, limit }) => {
      const { token } = getCredentials(account);
      if (!token) return ok({ error: `${account} is not configured` });
      const fields = "id,name,retailer_id,price,availability,image_url";
      const url = `${GRAPH_BASE}/${catalog_id}/products?fields=${fields}&limit=${limit}&access_token=${token}`;
      return ok({ account, catalog_id, data: await (await fetch(url)).json() });
    }
  );
}
