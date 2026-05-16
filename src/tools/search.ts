import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  NC_URL,
  NC_USER,
  parsePropfind,
  safeTool,
  jsonResult,
} from "../api-client.js";

/**
 * Nextcloud SEARCH endpoint at /remote.php/dav/ — uses a Sabre-DAV nc:filter-files report.
 * See https://docs.nextcloud.com/server/latest/developer_manual/client_apis/WebDAV/search.html
 */

function escapeXml(s: string): string {
  return s.replace(/[<>&"']/g, (c) => {
    switch (c) {
      case "<": return "&lt;";
      case ">": return "&gt;";
      case "&": return "&amp;";
      case '"': return "&quot;";
      case "'": return "&apos;";
      default: return c;
    }
  });
}

export function registerSearchTools(server: McpServer) {
  server.tool(
    "search_files",
    "Search files by filename (substring match). Returns matching paths under the user's root.",
    {
      query: z.string().min(1).describe("Filename substring to search for"),
      limit: z.number().int().min(1).max(500).default(50),
    },
    safeTool(async ({ query, limit }) => {
      const q = escapeXml(query);
      const body = `<?xml version="1.0" encoding="UTF-8"?>
<d:searchrequest xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns" xmlns:nc="http://nextcloud.org/ns">
  <d:basicsearch>
    <d:select><d:prop>
      <d:displayname/>
      <d:getcontentlength/>
      <d:getlastmodified/>
      <d:getcontenttype/>
      <d:resourcetype/>
    </d:prop></d:select>
    <d:from><d:scope>
      <d:href>/files/${encodeURIComponent(NC_USER)}</d:href>
      <d:depth>infinity</d:depth>
    </d:scope></d:from>
    <d:where>
      <d:like>
        <d:prop><d:displayname/></d:prop>
        <d:literal>%${q}%</d:literal>
      </d:like>
    </d:where>
    <d:orderby/>
    <d:limit><d:nresults>${limit}</d:nresults></d:limit>
  </d:basicsearch>
</d:searchrequest>`;

      const res = await fetch(`${NC_URL}/remote.php/dav/`, {
        method: "SEARCH",
        headers: {
          Authorization: "Basic " + Buffer.from(
            `${NC_USER}:${process.env.NEXTCLOUD_APP_PASSWORD}`
          ).toString("base64"),
          "Content-Type": "application/xml",
        },
        body,
        signal: AbortSignal.timeout(60_000),
      });
      const text = await res.text();
      if (!res.ok) {
        throw new Error(`SEARCH failed (${res.status}): ${text.slice(0, 300)}`);
      }
      const items = parsePropfind(text);
      return jsonResult({
        query,
        count: items.length,
        items: items.map((r) => ({
          name: r.path.split("/").pop() || "",
          path: r.path,
          type: r.isDirectory ? "folder" : "file",
          size: r.size,
          contentType: r.contentType,
          lastModified: r.lastModified,
        })),
      });
    })
  );
}
