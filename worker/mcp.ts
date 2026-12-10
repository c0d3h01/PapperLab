import { ERR, type JsonRpcResponse, MODERN_VERSION, SUPPORTED_VERSIONS, errorResponse, handleMessage, isRequest, requestVersion } from "../src/api/mcp";
import { toolServer } from "../src/api/server";
import { HOSTED_BODY_BYTES, hostedHost, readCapped } from "./hosted";

/*
 * Streamable HTTP for the hosted MCP server at /mcp. Stateless: every POST
 * carries whole JSON-RPC messages and gets a JSON reply; there are no
 * sessions and no server-sent streams, so GET and DELETE answer 405.
 *
 * The endpoint is public and carries no cookies or credentials, so any
 * Origin may call it; abuse is held back by per-client rate limits and the
 * size and time caps in hosted.ts.
 */

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, MCP-Protocol-Version, Mcp-Method, Mcp-Name, Mcp-Session-Id, Last-Event-ID",
  "Access-Control-Expose-Headers": "Retry-After",
  "Access-Control-Max-Age": "86400",
};

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS, ...extra },
  });
}

export async function handleMcp(request: Request, env: Env): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "POST") {
    return json(errorResponse(null, ERR.request, "This MCP server is stateless: send JSON-RPC with POST."), 405, { Allow: "POST, OPTIONS" });
  }
  if (!request.headers.get("Content-Type")?.includes("application/json")) {
    return json(errorResponse(null, ERR.request, "Send JSON with Content-Type: application/json."), 415);
  }

  let raw: Uint8Array;
  try {
    raw = await readCapped(request.body, HOSTED_BODY_BYTES, "The request");
  } catch {
    return json(errorResponse(null, ERR.request, `The request is larger than ${Math.round(HOSTED_BODY_BYTES / 1048576)} MB. Send smaller files or use the npm package locally.`), 413);
  }
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return json(errorResponse(null, ERR.parse, "The request body is not valid JSON."), 400);
  }
  const messages = Array.isArray(body) ? body : [body];
  if (!messages.length) return json(errorResponse(null, ERR.request, "Empty batch."), 400);

  // Header checks for the stateless revision: the version header must be
  // supported and agree with each request's _meta, and Mcp-Method must match.
  const headerVersion = request.headers.get("MCP-Protocol-Version");
  if (headerVersion && !SUPPORTED_VERSIONS.includes(headerVersion)) {
    const first = messages[0] as { id?: string | number };
    return json(errorResponse(first?.id ?? null, ERR.version, "Unsupported protocol version", { supported: SUPPORTED_VERSIONS, requested: headerVersion }), 400);
  }
  if (!Array.isArray(body)) {
    const metaVersion = requestVersion(body);
    const id = (body as { id?: string | number }).id ?? null;
    if (metaVersion && headerVersion && metaVersion !== headerVersion) {
      return json(errorResponse(id, ERR.request, "HeaderMismatch: MCP-Protocol-Version does not match the request's _meta protocol version."), 400);
    }
    const methodHeader = request.headers.get("Mcp-Method");
    const method = (body as { method?: unknown }).method;
    if (metaVersion === MODERN_VERSION && typeof method === "string" && methodHeader !== null && methodHeader !== method) {
      return json(errorResponse(id, ERR.request, "HeaderMismatch: Mcp-Method does not match the request's method."), 400);
    }
  }

  // Tool calls do the work, so only they spend the rate limit.
  const calls = messages.filter((m) => isRequest(m) && (m as { method: string }).method === "tools/call").length;
  if (calls) {
    const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
    for (let i = 0; i < calls; i++) {
      const { success } = await env.TOOLS_LIMITER.limit({ key: `tools:${ip}` });
      if (!success) {
        const first = messages[0] as { id?: string | number };
        return json(errorResponse(first?.id ?? null, ERR.request, "Too many tool calls. Wait a minute and try again, or use the npm package for unlimited local runs."), 429, { "Retry-After": "60" });
      }
    }
  }

  const server = toolServer(hostedHost(env));
  const replies: JsonRpcResponse[] = [];
  for (const m of messages) {
    const reply = await handleMessage(server, m, request.signal);
    if (reply) replies.push(reply);
  }
  if (!replies.length) return new Response(null, { status: 202, headers: CORS });

  // Modern clients expect HTTP status to mirror a few protocol errors.
  if (!Array.isArray(body)) {
    const reply = replies[0]!;
    if ("error" in reply) {
      if (reply.error.code === ERR.version) return json(reply, 400);
      if (reply.error.code === ERR.method && requestVersion(body) === MODERN_VERSION) return json(reply, 404);
    }
    return json(reply);
  }
  return json(replies);
}
