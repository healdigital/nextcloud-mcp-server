# Nextcloud MCP Server

MCP (Model Context Protocol) server for Nextcloud. Exposes the WebDAV files API and OCS sharing/account APIs as MCP tools so that an agent can list, read, write, move, share, and search files in a Nextcloud instance.

Follows the same packaging convention as the Heal Digital `atera-mcp-server` / `sellsy-mcp` wrappers: ESM + TypeScript, `bin` entry, stdio transport, runnable via `npx -y github:healdigital/nextcloud-mcp-server`.

## Environment

| Variable | Required | Description |
|----------|----------|-------------|
| `NEXTCLOUD_URL` | yes | Base URL, e.g. `https://drive.heal-digital.com` (no trailing slash) |
| `NEXTCLOUD_USER` | yes | Nextcloud user ID |
| `NEXTCLOUD_APP_PASSWORD` | yes | App password (Settings → Security → Devices & sessions → Create new app password) |

Use an app password, not the account password — Nextcloud lets you revoke it without changing the main login, and it bypasses 2FA cleanly.

## Local run

```bash
npm install
npm run build
NEXTCLOUD_URL=https://drive.heal-digital.com \
NEXTCLOUD_USER=admin \
NEXTCLOUD_APP_PASSWORD=... \
node dist/index.js
```

## Tools

### Files (WebDAV)

| Tool | Description |
|------|-------------|
| `list_files` | List files and folders at a path |
| `get_file` | Download a file (utf8 or base64) |
| `upload_file` | Upload content to a path |
| `delete_file` | Delete a file or folder |
| `move_file` | Move/rename |
| `copy_file` | Copy |
| `create_folder` | Create a folder (MKCOL) |

### Sharing (OCS)

| Tool | Description |
|------|-------------|
| `create_share_link` | Public link with optional password, expiry, permissions preset |
| `share_with_user` | Share with a specific Nextcloud user |
| `list_shares` | List shares of the current user |
| `update_share` | Change permissions/password/expiry/note |
| `delete_share` | Revoke a share |

### Search

| Tool | Description |
|------|-------------|
| `search_files` | Filename substring search across the user's tree |

### Account

| Tool | Description |
|------|-------------|
| `get_account` | Current user profile + quota |
| `list_users` | List user IDs (admin only) |

## Permission presets

Share tools accept a `permissions` enum to avoid bitmask gymnastics:

- `view` — read only (1)
- `edit` — read + update + create + delete (15)
- `full` — all including reshare (31)

## Paperclip integration

Register as an MCP profile with `secret_ref` env bindings (not plain values):

```jsonc
{
  "name": "nextcloud",
  "command": "npx",
  "args": ["-y", "github:healdigital/nextcloud-mcp-server"],
  "env": {
    "NEXTCLOUD_URL": { "secret_ref": "nextcloud_url" },
    "NEXTCLOUD_USER": { "secret_ref": "nextcloud_user" },
    "NEXTCLOUD_APP_PASSWORD": { "secret_ref": "nextcloud_app_password" }
  },
  "enabledByDefault": false
}
```

Assign per-agent through `mcp-profile-assignments` rather than enabling globally.

## License

ISC
