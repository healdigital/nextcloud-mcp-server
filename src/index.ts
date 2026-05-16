#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { registerFileTools } from "./tools/files.js";
import { registerShareTools } from "./tools/shares.js";
import { registerSearchTools } from "./tools/search.js";
import { registerAccountTools } from "./tools/account.js";

const server = new McpServer({
  name: "nextcloud",
  version: "1.0.0",
  description:
    "MCP Server for Nextcloud (files, folders, shares, search) via WebDAV + OCS APIs. Authenticated with an app password.",
});

registerFileTools(server);
registerShareTools(server);
registerSearchTools(server);
registerAccountTools(server);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Nextcloud MCP Server running on stdio");
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
