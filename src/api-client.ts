/**
 * Nextcloud API client: WebDAV for files + OCS for sharing/users/account.
 * Auth: HTTP Basic with username + app password (preferred over user password).
 */

const RAW_URL = process.env.NEXTCLOUD_URL || "";
const USER = process.env.NEXTCLOUD_USER || "";
const APP_PASSWORD = process.env.NEXTCLOUD_APP_PASSWORD || "";
const REQUEST_TIMEOUT_MS = 60_000; // generous: uploads/downloads can be slow

if (!RAW_URL) {
  console.error("FATAL: NEXTCLOUD_URL is not set (e.g. https://drive.example.com).");
  process.exit(1);
}
if (!USER) {
  console.error("FATAL: NEXTCLOUD_USER is not set.");
  process.exit(1);
}
if (!APP_PASSWORD) {
  console.error("FATAL: NEXTCLOUD_APP_PASSWORD is not set (generate at Settings → Security → Devices & sessions).");
  process.exit(1);
}

export const NC_URL = RAW_URL.replace(/\/+$/, "");
export const NC_USER = USER;
const AUTH_HEADER = "Basic " + Buffer.from(`${USER}:${APP_PASSWORD}`).toString("base64");

export const WEBDAV_BASE = `${NC_URL}/remote.php/dav/files/${encodeURIComponent(USER)}`;
export const OCS_BASE = `${NC_URL}/ocs/v2.php`;

function ocsHeaders(): Record<string, string> {
  return {
    Authorization: AUTH_HEADER,
    "OCS-APIRequest": "true",
    Accept: "application/json",
  };
}

function webdavHeaders(extra?: Record<string, string>): Record<string, string> {
  return { Authorization: AUTH_HEADER, ...extra };
}

/**
 * Normalize a user-provided path:
 * - leading slash optional
 * - URI-encode each segment but keep the `/` separators
 */
export function normalizePath(p: string): string {
  const trimmed = (p || "").trim().replace(/^\/+/, "");
  if (!trimmed) return "";
  return trimmed
    .split("/")
    .filter((s) => s.length > 0)
    .map((s) => encodeURIComponent(s))
    .join("/");
}

export function webdavUrl(path: string): string {
  const np = normalizePath(path);
  return np ? `${WEBDAV_BASE}/${np}` : WEBDAV_BASE;
}

/** Generic WebDAV request returning text body + headers. */
export async function webdavRequest(
  method: string,
  path: string,
  body?: BodyInit | null,
  extraHeaders?: Record<string, string>
): Promise<{ status: number; body: string; headers: Headers }> {
  const res = await fetch(webdavUrl(path), {
    method,
    headers: webdavHeaders(extraHeaders),
    body: body ?? undefined,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const text = await res.text();
  if (res.status >= 400) {
    throw new Error(`WebDAV ${method} ${path} failed (${res.status}): ${text.slice(0, 500)}`);
  }
  return { status: res.status, body: text, headers: res.headers };
}

/** WebDAV PROPFIND parser → array of resources. */
export interface WebdavResource {
  href: string;
  path: string; // path relative to user root (no leading slash)
  isDirectory: boolean;
  size?: number;
  lastModified?: string;
  contentType?: string;
  etag?: string;
}

export function parsePropfind(xml: string): WebdavResource[] {
  // Minimal regex-based parser — Nextcloud's PROPFIND response is small + well-formed.
  // For robustness without a deps explosion we extract <d:response>…</d:response> blocks.
  const items: WebdavResource[] = [];
  const responses = xml.match(/<d:response[\s\S]*?<\/d:response>/g) || [];
  const userRootPrefix = `/remote.php/dav/files/${encodeURIComponent(NC_USER)}/`;
  for (const r of responses) {
    const href = (r.match(/<d:href>([\s\S]*?)<\/d:href>/) || [])[1] || "";
    const isCollection = /<d:resourcetype>\s*<d:collection\s*\/>/.test(r);
    const size = parseInt((r.match(/<d:getcontentlength>([^<]+)<\/d:getcontentlength>/) || [])[1] || "0", 10);
    const lastModified = (r.match(/<d:getlastmodified>([^<]+)<\/d:getlastmodified>/) || [])[1];
    const contentType = (r.match(/<d:getcontenttype>([^<]+)<\/d:getcontenttype>/) || [])[1];
    const etag = (r.match(/<d:getetag>([^<]+)<\/d:getetag>/) || [])[1]?.replace(/"/g, "");
    let rel = decodeURIComponent(href);
    if (rel.startsWith(userRootPrefix.replace(/%[0-9A-Fa-f]{2}/g, (m) => decodeURIComponent(m)))) {
      rel = rel.slice(userRootPrefix.length - 1);
    }
    rel = rel.replace(/^\/+/, "").replace(/\/+$/, "");
    items.push({
      href,
      path: rel,
      isDirectory: isCollection,
      size: Number.isFinite(size) ? size : undefined,
      lastModified,
      contentType,
      etag,
    });
  }
  return items;
}

/** OCS GET/POST/PUT/DELETE returning the `ocs.data` payload (or throwing on non-200). */
export async function ocsRequest<T = unknown>(
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  body?: Record<string, unknown>
): Promise<T> {
  const url = new URL(`${OCS_BASE}${path}`);
  url.searchParams.set("format", "json");

  let payload: string | undefined;
  const headers = ocsHeaders();
  if (body) {
    payload = JSON.stringify(body);
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(url.toString(), {
    method,
    headers,
    body: payload,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`OCS ${method} ${path} failed (${res.status}): ${text.slice(0, 500)}`);
  }
  let parsed: any;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`OCS ${method} ${path}: non-JSON response: ${text.slice(0, 200)}`);
  }
  const meta = parsed?.ocs?.meta;
  if (meta && meta.status !== "ok") {
    throw new Error(`OCS ${method} ${path}: ${meta.statuscode} ${meta.message || ""}`.trim());
  }
  return parsed?.ocs?.data as T;
}

// --- MCP helper plumbing (mirrors the Atera/Sellsy convention) ---

export type ToolResult = {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
};
export type ToolHandler<T> = (params: T) => Promise<ToolResult>;

export function safeTool<T>(handler: ToolHandler<T>): ToolHandler<T> {
  return async (params: T): Promise<ToolResult> => {
    try {
      return await handler(params);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        content: [{ type: "text", text: `Error: ${message}` }],
        isError: true,
      };
    }
  };
}

export function jsonResult(data: unknown): ToolResult {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
}

export function textResult(text: string): ToolResult {
  return { content: [{ type: "text", text }] };
}
