/*
 * A small, dependency-free Model Context Protocol server core. It speaks
 * JSON-RPC and nothing else, so the same code answers over Streamable HTTP
 * in the Worker and over stdio in the npm package.
 *
 * Two eras of the protocol are supported:
 *  - 2026-07-28: stateless. No handshake; each request carries its version
 *    in params._meta, and clients may probe with server/discover.
 *  - 2024-11-05 to 2025-11-25: an initialize handshake first. This server
 *    keeps no session state either way, so the handshake only negotiates
 *    the version.
 */

export const MODERN_VERSION = "2026-07-28";
export const LEGACY_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
export const SUPPORTED_VERSIONS = [MODERN_VERSION, ...LEGACY_VERSIONS];

const META_VERSION = "io.modelcontextprotocol/protocolVersion";
const META_SERVER = "io.modelcontextprotocol/serverInfo";

export const ERR = {
  parse: -32700,
  request: -32600,
  method: -32601,
  params: -32602,
  internal: -32603,
  version: -32022,
} as const;

export interface McpToolInfo {
  name: string;
  title?: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: Record<string, unknown>;
}

export type McpContent =
  | { type: "text"; text: string }
  | { type: "resource"; resource: { uri: string; mimeType: string; text?: string; blob?: string } }
  | { type: "resource_link"; uri: string; name: string; mimeType?: string; size?: number };

export interface McpCallResult {
  content: McpContent[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

export interface McpServer {
  info: { name: string; title: string; version: string; websiteUrl?: string };
  instructions: string;
  tools: () => McpToolInfo[];
  /** Runs a tool. Throw McpError for protocol problems; return isError for tool failures. */
  call: (name: string, args: Record<string, unknown>, signal?: AbortSignal) => Promise<McpCallResult>;
}

export class McpError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: unknown,
  ) {
    super(message);
  }
}

type Id = string | number;
interface Message {
  jsonrpc?: unknown;
  id?: unknown;
  method?: unknown;
  params?: unknown;
}

export type JsonRpcResponse =
  | { jsonrpc: "2.0"; id: Id | null; result: unknown }
  | { jsonrpc: "2.0"; id: Id | null; error: { code: number; message: string; data?: unknown } };

const isId = (v: unknown): v is Id => typeof v === "string" || (typeof v === "number" && Number.isFinite(v));

/** The protocol version a request names in its _meta, if any. */
export function requestVersion(msg: unknown): string | undefined {
  const params = (msg as Message | null)?.params;
  const meta = params && typeof params === "object" ? (params as { _meta?: Record<string, unknown> })._meta : undefined;
  const v = meta?.[META_VERSION];
  return typeof v === "string" ? v : undefined;
}

export const isRequest = (msg: unknown): boolean => {
  const m = msg as Message | null;
  return Boolean(m && typeof m === "object" && typeof m.method === "string" && isId(m.id));
};

export function errorResponse(id: Id | null, code: number, message: string, data?: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: data === undefined ? { code, message } : { code, message, data } };
}

/**
 * Handles one JSON-RPC message. Returns the response, or null for
 * notifications and stray responses, which get no reply.
 */
export async function handleMessage(server: McpServer, raw: unknown, signal?: AbortSignal): Promise<JsonRpcResponse | null> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return errorResponse(null, ERR.request, "Expected a JSON-RPC 2.0 message object.");
  const msg = raw as Message;
  if (msg.jsonrpc !== "2.0") return errorResponse(isId(msg.id) ? msg.id : null, ERR.request, 'Set "jsonrpc": "2.0".');
  // Notifications (no id) and responses to server requests need no reply.
  if (msg.id === undefined || typeof msg.method !== "string") return null;
  if (!isId(msg.id)) return errorResponse(null, ERR.request, "The id must be a string or a number.");
  const id = msg.id;
  const params = (msg.params && typeof msg.params === "object" ? msg.params : {}) as Record<string, unknown>;

  const version = requestVersion(msg);
  if (version !== undefined && !SUPPORTED_VERSIONS.includes(version)) {
    return errorResponse(id, ERR.version, "Unsupported protocol version", { supported: SUPPORTED_VERSIONS, requested: version });
  }
  const modern = version === MODERN_VERSION;
  const serverMeta = { [META_SERVER]: { name: server.info.name, version: server.info.version } };
  const complete = <T extends Record<string, unknown>>(result: T) => (modern ? { resultType: "complete", ...result, _meta: serverMeta } : result);

  try {
    switch (msg.method) {
      case "initialize": {
        const requested = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
        const protocolVersion = LEGACY_VERSIONS.includes(requested) ? requested : LEGACY_VERSIONS[0]!;
        return ok(id, {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: server.info,
          instructions: server.instructions,
        });
      }
      case "server/discover":
        return ok(id, {
          resultType: "complete",
          supportedVersions: SUPPORTED_VERSIONS,
          capabilities: { tools: { listChanged: false } },
          instructions: server.instructions,
          ttlMs: 3_600_000,
          cacheScope: "public",
          _meta: serverMeta,
        });
      case "ping":
        return ok(id, complete({}));
      case "tools/list":
        return ok(id, complete(modern ? { tools: server.tools(), ttlMs: 3_600_000, cacheScope: "public" } : { tools: server.tools() }));
      case "tools/call": {
        const name = params.name;
        if (typeof name !== "string" || !server.tools().some((t) => t.name === name)) {
          throw new McpError(ERR.params, `Unknown tool: ${String(name)}. Call tools/list to see the tools.`);
        }
        const args = params.arguments ?? {};
        if (typeof args !== "object" || Array.isArray(args)) throw new McpError(ERR.params, "arguments must be an object.");
        return ok(id, complete({ ...(await server.call(name, args as Record<string, unknown>, signal)) }));
      }
      // Optional lists this server has nothing for: answer empty rather than fail.
      case "resources/list":
        return ok(id, complete({ resources: [] }));
      case "resources/templates/list":
        return ok(id, complete({ resourceTemplates: [] }));
      case "prompts/list":
        return ok(id, complete({ prompts: [] }));
      default:
        return errorResponse(id, ERR.method, `Method not found: ${msg.method}`);
    }
  } catch (e) {
    if (e instanceof McpError) return errorResponse(id, e.code, e.message, e.data);
    return errorResponse(id, ERR.internal, "The server hit an unexpected error. Try again.");
  }
}

function ok(id: Id, result: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id, result };
}

/** Base64 helpers that work in Workers, browsers and Node alike. */
export function toBase64(bytes: Uint8Array): string {
  let s = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(s);
}

export function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/^data:[^,]*,/, "").replace(/\s+/g, "");
  let bin: string;
  try {
    bin = atob(clean);
  } catch {
    throw new McpError(ERR.params, "A file's base64 content is not valid Base64.");
  }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
