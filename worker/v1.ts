import { version } from "../package.json";
import { TOOL_MAP } from "../src/catalog/tools";
import { callTool, deliverables, errorMessage } from "../src/api/call";
import { toBase64 } from "../src/api/mcp";
import { openapi } from "../src/api/openapi";
import { assetKeys, inputSchema } from "../src/api/schema";
import { type FileRef, describeTool } from "../src/api/server";
import { HOSTED_TOOL_IDS, hostedTools } from "../src/api/surface";
import { ToolError, invalid } from "../src/engine/errors";
import type { InputFile } from "../src/engine/types";
import { HOSTED_BODY_BYTES, HOSTED_LIMITS, hostedHost, readCapped } from "./hosted";

/*
 * The public HTTP API at /api/v1. Same tools, limits and privacy as the MCP
 * server, for programs that are not AI clients: scripts, CI jobs, no-code
 * automations and other web apps. Open CORS: there are no credentials.
 */

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Expose-Headers": "Content-Disposition, Retry-After, X-Tools-Files",
  "Access-Control-Max-Age": "86400",
};

const STATUS: Record<string, number> = { too_large: 413, rate_limited: 429, network: 422, password_required: 422, password_wrong: 422, not_pdf: 422, damaged: 422, unsupported: 422, empty: 422 };

function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body, null, status === 200 ? 2 : 0), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...CORS, ...extra },
  });
}

const fail = (status: number, code: string, message: string, extra: Record<string, string> = {}) => json({ error: { code, message } }, status, extra);

const toolInfo = (id: string) => {
  const t = TOOL_MAP[id]!;
  return {
    id: t.id,
    name: t.name,
    group: t.group,
    description: describeTool(t, "hosted"),
    accepts: t.accept || "*",
    files: { min: t.allowNoInput ? 0 : t.minFiles, max: t.maxFiles },
    endpoint: `/api/v1/tools/${t.id}`,
    input: inputSchema(t, "hosted"),
    page: `https://tools.harshalsawant.com/tools/${t.id}/`,
  };
};

export async function handleV1(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, "").replace(/\/$/, "") || "/";
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

  if (request.method === "GET" || request.method === "HEAD") {
    if (path === "/" || path === "/tools") {
      return json({
        version,
        limits: { fileBytes: HOSTED_LIMITS.fileBytes, totalBytes: HOSTED_LIMITS.totalBytes, timeoutSeconds: HOSTED_LIMITS.timeoutMs / 1000 },
        docs: "https://tools.harshalsawant.com/developers/",
        openapi: `${url.origin}/api/v1/openapi.json`,
        tools: HOSTED_TOOL_IDS.map(toolInfo),
      });
    }
    if (path === "/openapi.json") return json(openapi(hostedTools(), version, url.origin));
    const m = path.match(/^\/tools\/([a-z0-9-]+)$/);
    if (m && (HOSTED_TOOL_IDS as readonly string[]).includes(m[1]!)) return json(toolInfo(m[1]!));
    return fail(404, "not_found", "No such API route. See /api/v1/tools.");
  }
  if (request.method !== "POST") return fail(405, "method", "Use GET to read and POST to run a tool.", { Allow: "GET, POST, OPTIONS" });

  const m = path.match(/^\/tools\/([a-z0-9-]+)$/);
  const id = m?.[1];
  if (!id || !(HOSTED_TOOL_IDS as readonly string[]).includes(id)) {
    return fail(404, "unknown_tool", `No hosted tool called “${id ?? path}”. GET /api/v1/tools lists them.`);
  }
  const tool = TOOL_MAP[id]!;

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  if (!(await env.TOOLS_LIMITER.limit({ key: `tools:${ip}` })).success) {
    return fail(429, "rate_limited", "Too many tool calls. Wait a minute and try again, or use the npm package for unlimited local runs.", { "Retry-After": "60" });
  }

  const host = hostedHost(env);
  try {
    const input = await readInput(request, tool.id, host.resolve);
    const run = await host.load(tool.id);
    const result = await callTool(tool, run, input, HOSTED_LIMITS, request.signal);
    if (url.searchParams.get("output") === "json") {
      const files = deliverables(result, "parts");
      return json({
        tool: tool.id,
        files: files.map((f) => ({ name: f.name, type: f.type.split(";")[0], size: f.bytes.length, base64: toBase64(f.bytes) })),
        report: result.report ?? [],
        ...(result.text ? { text: result.text } : {}),
        ...(result.data !== undefined ? { data: result.data } : {}),
      });
    }
    const [file] = deliverables(result, "single");
    if (!file) return json({ tool: tool.id, report: result.report ?? [], text: result.text ?? "" });
    return new Response(file.bytes, {
      headers: {
        "Content-Type": file.type || "application/octet-stream",
        "Content-Disposition": `attachment; filename="${file.name.replace(/[^\x20-\x7e]|"/g, "_")}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
        "Cache-Control": "no-store",
        "X-Tools-Files": String(result.files.length),
        ...CORS,
      },
    });
  } catch (e) {
    if (!(e instanceof ToolError)) console.error(JSON.stringify({ level: "error", route: "v1", tool: id, message: e instanceof Error ? e.message : String(e) }));
    const { code, message } = errorMessage(e);
    return fail(code === "invalid_input" || code === "cancelled" ? 400 : (STATUS[code] ?? 422), code, message);
  }
}

/** Reads files and options from multipart form data or JSON. */
async function readInput(request: Request, id: string, resolve: (ref: FileRef) => Promise<InputFile>) {
  const tool = TOOL_MAP[id]!;
  const type = request.headers.get("Content-Type") ?? "";
  const declared = Number(request.headers.get("Content-Length") ?? 0);
  if (declared > HOSTED_BODY_BYTES) throw new ToolError("too_large", `The request is larger than ${Math.round(HOSTED_BODY_BYTES / 1048576)} MB.`);
  const assetSet = new Set(assetKeys(tool));
  const files: InputFile[] = [];
  const assets: Record<string, InputFile> = {};
  let options: Record<string, unknown> = {};

  if (type.includes("multipart/form-data")) {
    const raw = await readCapped(request.body, HOSTED_BODY_BYTES, "The request");
    const form = await new Response(raw, { headers: { "Content-Type": type } }).formData();
    for (const [key, value] of form.entries()) {
      if (typeof value !== "string") {
        const f = { name: value.name || "file", type: value.type, bytes: new Uint8Array(await value.arrayBuffer()) };
        if (assetSet.has(key)) assets[key] = f;
        else if (key === "file" || key === "files" || key === "files[]") files.push(f);
        else throw invalid(`Unexpected file field “${key}”. Send input files as “file”.`);
      } else if (key === "options") {
        options = { ...options, ...parseOptions(value) };
      } else if (key === "url" || key === "urls") {
        files.push(await resolve({ url: value }));
      } else {
        const field = tool.fields.find((f) => f.key === key);
        if (field?.type === "checks") options[key] = [...((options[key] as string[]) ?? []), ...value.split(",").map((s) => s.trim()).filter(Boolean)];
        else options[key] = value;
      }
    }
  } else if (type.includes("application/json")) {
    const raw = await readCapped(request.body, HOSTED_BODY_BYTES, "The request");
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(new TextDecoder().decode(raw)) as Record<string, unknown>;
    } catch {
      throw invalid("The request body is not valid JSON.");
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) throw invalid("Send a JSON object with files and options.");
    const refs = body.files ?? [];
    if (!Array.isArray(refs)) throw invalid('"files" must be a list.');
    for (const ref of refs) files.push(await resolve(typeof ref === "string" ? { url: ref } : (ref as FileRef)));
    for (const key of assetSet) if (body[key]) assets[key] = await resolve(body[key] as FileRef);
    const rest = Object.fromEntries(Object.entries(body).filter(([k]) => k !== "files" && k !== "options" && !assetSet.has(k)));
    options = { ...rest, ...(body.options && typeof body.options === "object" ? (body.options as Record<string, unknown>) : {}) };
  } else if (tool.allowNoInput && !type) {
    // An empty POST runs a tool that needs no file with its defaults.
  } else {
    throw new ToolError("unsupported", "Send multipart/form-data (file fields) or application/json (files as base64 or url).");
  }
  return { files, assets, options };
}

function parseOptions(text: string): Record<string, unknown> {
  try {
    const v = JSON.parse(text) as unknown;
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    // fall through
  }
  throw invalid('The "options" field must be a JSON object.');
}
