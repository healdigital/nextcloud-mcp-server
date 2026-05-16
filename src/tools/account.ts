import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { NC_USER, ocsRequest, safeTool, jsonResult } from "../api-client.js";

export function registerAccountTools(server: McpServer) {
  server.tool(
    "get_account",
    "Get the current Nextcloud user's profile, quota and storage usage.",
    {},
    safeTool(async () => {
      const data = await ocsRequest<any>("GET", `/cloud/users/${encodeURIComponent(NC_USER)}`);
      return jsonResult({
        id: data?.id,
        displayname: data?.displayname,
        email: data?.email,
        groups: data?.groups,
        quota: data?.quota,
        enabled: data?.enabled,
        lastLogin: data?.lastLogin,
      });
    })
  );

  server.tool(
    "list_users",
    "List Nextcloud user IDs (admin permission required).",
    {
      search: z.string().optional().describe("Filter substring"),
      limit: z.number().int().min(1).max(500).default(100),
    },
    safeTool(async ({ search, limit }) => {
      let path = `/cloud/users?limit=${limit}`;
      if (search) path += `&search=${encodeURIComponent(search)}`;
      const data = await ocsRequest<any>("GET", path);
      return jsonResult(data);
    })
  );
}
