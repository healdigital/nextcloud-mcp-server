import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ocsRequest, safeTool, jsonResult, textResult } from "../api-client.js";

const SHARE_API = "/apps/files_sharing/api/v1/shares";

// Share types per Nextcloud OCS docs:
// 0=user, 1=group, 3=public link, 4=email, 6=federated cloud, 7=circle, 10=Talk room
const SHARE_TYPES = {
  user: 0,
  group: 1,
  public: 3,
  email: 4,
  federated: 6,
  circle: 7,
  talk: 10,
} as const;

// Permissions bitmask:
// 1=read, 2=update, 4=create, 8=delete, 16=share. 31 = all.
const PERMISSION_PRESETS = {
  view: 1,
  download: 1,
  edit: 1 | 2 | 4 | 8,
  full: 31,
} as const;

export function registerShareTools(server: McpServer) {
  server.tool(
    "create_share_link",
    "Create a public share link for a file or folder. Returns the share URL.",
    {
      path: z.string().describe("Path of the file or folder to share (relative to user root)"),
      permissions: z.enum(["view", "edit", "full"]).default("view"),
      password: z.string().optional().describe("Optional password protection"),
      expireDate: z.string().optional().describe("ISO date (YYYY-MM-DD) for expiry"),
      note: z.string().optional().describe("Optional note shown to recipients"),
    },
    safeTool(async ({ path, permissions, password, expireDate, note }) => {
      const body: Record<string, unknown> = {
        path: path.startsWith("/") ? path : `/${path}`,
        shareType: SHARE_TYPES.public,
        permissions: PERMISSION_PRESETS[permissions],
      };
      if (password) body.password = password;
      if (expireDate) body.expireDate = expireDate;
      if (note) body.note = note;
      const data = await ocsRequest<any>("POST", SHARE_API, body);
      return jsonResult({
        id: data.id,
        url: data.url,
        token: data.token,
        path: data.path,
        permissions: data.permissions,
        expiration: data.expiration,
      });
    })
  );

  server.tool(
    "share_with_user",
    "Share a file/folder with a specific Nextcloud user.",
    {
      path: z.string(),
      shareWith: z.string().describe("Target Nextcloud user ID"),
      permissions: z.enum(["view", "edit", "full"]).default("edit"),
    },
    safeTool(async ({ path, shareWith, permissions }) => {
      const data = await ocsRequest<any>("POST", SHARE_API, {
        path: path.startsWith("/") ? path : `/${path}`,
        shareType: SHARE_TYPES.user,
        shareWith,
        permissions: PERMISSION_PRESETS[permissions],
      });
      return jsonResult(data);
    })
  );

  server.tool(
    "list_shares",
    "List all shares for the current user, optionally filtered by path.",
    {
      path: z.string().optional().describe("Filter to shares of this path"),
      reshares: z.boolean().default(false).describe("Include reshares from other users"),
    },
    safeTool(async ({ path, reshares }) => {
      let url = SHARE_API;
      const params: string[] = [];
      if (path) params.push(`path=${encodeURIComponent(path)}`);
      if (reshares) params.push("reshares=true");
      if (params.length) url += `?${params.join("&")}`;
      const data = await ocsRequest<any[]>("GET", url);
      return jsonResult({
        count: Array.isArray(data) ? data.length : 0,
        shares: data,
      });
    })
  );

  server.tool(
    "delete_share",
    "Revoke a share by its ID.",
    { id: z.union([z.string(), z.number()]).describe("Share ID") },
    safeTool(async ({ id }) => {
      await ocsRequest("DELETE", `${SHARE_API}/${id}`);
      return textResult(`Share ${id} revoked`);
    })
  );

  server.tool(
    "update_share",
    "Update permissions, password, expiry, or note of an existing share.",
    {
      id: z.union([z.string(), z.number()]),
      permissions: z.enum(["view", "edit", "full"]).optional(),
      password: z.string().optional().describe("Set to empty string to remove password"),
      expireDate: z.string().optional().describe("YYYY-MM-DD; empty string to clear"),
      note: z.string().optional(),
    },
    safeTool(async ({ id, permissions, password, expireDate, note }) => {
      const body: Record<string, unknown> = {};
      if (permissions) body.permissions = PERMISSION_PRESETS[permissions];
      if (password !== undefined) body.password = password;
      if (expireDate !== undefined) body.expireDate = expireDate;
      if (note !== undefined) body.note = note;
      const data = await ocsRequest("PUT", `${SHARE_API}/${id}`, body);
      return jsonResult(data);
    })
  );
}
