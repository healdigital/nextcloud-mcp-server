import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  WEBDAV_BASE,
  webdavRequest,
  parsePropfind,
  safeTool,
  jsonResult,
  textResult,
  normalizePath,
} from "../api-client.js";

const PROPFIND_BODY = `<?xml version="1.0"?>
<d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns" xmlns:nc="http://nextcloud.org/ns">
  <d:prop>
    <d:resourcetype/>
    <d:getcontentlength/>
    <d:getlastmodified/>
    <d:getcontenttype/>
    <d:getetag/>
    <oc:size/>
  </d:prop>
</d:propfind>`;

export function registerFileTools(server: McpServer) {
  server.tool(
    "list_files",
    "List files and folders at a given path in Nextcloud. Path is relative to the user's root (e.g. '' for root, 'Documents', 'Photos/2024').",
    {
      path: z.string().default("").describe("Folder path (empty for root)"),
      depth: z.enum(["0", "1", "infinity"]).default("1").describe("WebDAV depth header"),
    },
    safeTool(async ({ path, depth }) => {
      const { body } = await webdavRequest("PROPFIND", path, PROPFIND_BODY, {
        Depth: depth,
        "Content-Type": "application/xml",
      });
      const items = parsePropfind(body)
        // PROPFIND includes the queried folder itself first — drop it for clean listings
        .filter((r) => r.path !== normalizePath(path).split("/").map(decodeURIComponent).join("/"));
      return jsonResult({
        path: path || "/",
        count: items.length,
        items: items.map((r) => ({
          name: r.path.split("/").pop() || "",
          path: r.path,
          type: r.isDirectory ? "folder" : "file",
          size: r.size,
          contentType: r.contentType,
          lastModified: r.lastModified,
          etag: r.etag,
        })),
      });
    })
  );

  server.tool(
    "get_file",
    "Download a file's content. Returns text for text/* mime types, base64 otherwise. Path is relative to user root.",
    {
      path: z.string().describe("File path"),
      asBase64: z.boolean().default(false).describe("Force base64 encoding regardless of mime type"),
    },
    safeTool(async ({ path, asBase64 }) => {
      const res = await fetch(`${WEBDAV_BASE}/${normalizePath(path)}`, {
        method: "GET",
        headers: { Authorization: "Basic " + Buffer.from(
          `${process.env.NEXTCLOUD_USER}:${process.env.NEXTCLOUD_APP_PASSWORD}`
        ).toString("base64") },
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok) {
        throw new Error(`GET ${path} failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
      }
      const contentType = res.headers.get("content-type") || "application/octet-stream";
      const buf = Buffer.from(await res.arrayBuffer());
      const isText = !asBase64 && /^(text\/|application\/(json|xml|javascript|x-yaml))/.test(contentType);
      return jsonResult({
        path,
        contentType,
        size: buf.length,
        encoding: isText ? "utf8" : "base64",
        content: isText ? buf.toString("utf8") : buf.toString("base64"),
      });
    })
  );

  server.tool(
    "upload_file",
    "Upload a file to Nextcloud at the given path. Content is utf8 by default; pass contentBase64=true if content is base64-encoded binary.",
    {
      path: z.string().describe("Destination file path (will overwrite if exists)"),
      content: z.string().describe("File content (utf8 text or base64)"),
      contentBase64: z.boolean().default(false).describe("Set true if content is base64-encoded"),
      contentType: z.string().optional().describe("Optional Content-Type header"),
    },
    safeTool(async ({ path, content, contentBase64, contentType }) => {
      const body = contentBase64 ? Buffer.from(content, "base64") : Buffer.from(content, "utf8");
      const headers: Record<string, string> = {};
      if (contentType) headers["Content-Type"] = contentType;
      await webdavRequest("PUT", path, body, headers);
      return textResult(`Uploaded ${body.length} bytes to ${path}`);
    })
  );

  server.tool(
    "delete_file",
    "Delete a file or folder (recursive for folders).",
    { path: z.string().describe("Path to delete") },
    safeTool(async ({ path }) => {
      await webdavRequest("DELETE", path);
      return textResult(`Deleted ${path}`);
    })
  );

  server.tool(
    "move_file",
    "Move or rename a file/folder.",
    {
      from: z.string().describe("Source path"),
      to: z.string().describe("Destination path"),
      overwrite: z.boolean().default(false),
    },
    safeTool(async ({ from, to, overwrite }) => {
      await webdavRequest("MOVE", from, null, {
        Destination: `${WEBDAV_BASE}/${normalizePath(to)}`,
        Overwrite: overwrite ? "T" : "F",
      });
      return textResult(`Moved ${from} → ${to}`);
    })
  );

  server.tool(
    "copy_file",
    "Copy a file/folder.",
    {
      from: z.string().describe("Source path"),
      to: z.string().describe("Destination path"),
      overwrite: z.boolean().default(false),
    },
    safeTool(async ({ from, to, overwrite }) => {
      await webdavRequest("COPY", from, null, {
        Destination: `${WEBDAV_BASE}/${normalizePath(to)}`,
        Overwrite: overwrite ? "T" : "F",
      });
      return textResult(`Copied ${from} → ${to}`);
    })
  );

  server.tool(
    "create_folder",
    "Create a folder (MKCOL). Parent folders must already exist.",
    { path: z.string().describe("Folder path to create") },
    safeTool(async ({ path }) => {
      await webdavRequest("MKCOL", path);
      return textResult(`Created folder ${path}`);
    })
  );
}
