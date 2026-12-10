import { version } from "../package.json";
import { TOOL_MAP } from "../src/catalog/tools";
import { type Limits, deliverables, describeResult, isText } from "../src/api/call";
import { type McpCallResult, type McpContent, fromBase64, toBase64 } from "../src/api/mcp";
import { type FileRef, type Host } from "../src/api/server";
import { hostedTools } from "../src/api/surface";
import { ToolError, invalid } from "../src/engine/errors";
import { setFontLoader } from "../src/engine/fonts";
import type { InputFile, ToolResult } from "../src/engine/types";
import { publicURL } from "./guard";
import { HOSTED_LOADERS } from "./loaders";

/*
 * The hosted tool surface: the MCP server at /mcp and the HTTP API at
 * /api/v1. Files arrive in the request, are worked on in this isolate's
 * memory and leave in the response. Nothing is written anywhere, and file
 * names and contents are never logged.
 */

export const HOSTED_LIMITS: Limits = {
  fileBytes: 10 * 1024 * 1024,
  totalBytes: 20 * 1024 * 1024,
  timeoutMs: 25_000,
};

/** Largest request body: the file budget as Base64 plus room for JSON. */
export const HOSTED_BODY_BYTES = Math.ceil((HOSTED_LIMITS.totalBytes * 4) / 3) + 256 * 1024;

let fontsReady = false;
/** Office and stamp tools embed Noto fonts for non-Latin text; read them from the static assets. */
function useAssetFonts(env: Env) {
  if (fontsReady) return;
  fontsReady = true;
  setFontLoader(async (file) => {
    const res = await env.ASSETS.fetch(new Request(`https://assets.local/vendor/fonts/${file}`));
    if (!res.ok) throw new ToolError("unsupported", "A font needed for this text is unavailable. Try again later.");
    return new Uint8Array(await res.arrayBuffer());
  });
}

/** Reads a response body up to a byte limit without trusting Content-Length. */
export async function readCapped(body: ReadableStream<Uint8Array> | null, max: number, what: string): Promise<Uint8Array> {
  if (!body) return new Uint8Array(0);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new ToolError("too_large", `${what} is larger than ${Math.round(max / 1048576)} MB.`);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

function nameFromURL(url: URL, type: string): string {
  const last = decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() ?? "");
  if (last && /\.[a-z0-9]{2,5}$/i.test(last)) return last.slice(0, 200);
  const ext = type.includes("pdf") ? ".pdf" : type.includes("json") ? ".json" : type.includes("csv") ? ".csv" : "";
  return `download${ext}`;
}

export async function resolveHosted(ref: FileRef, signal?: AbortSignal): Promise<InputFile> {
  if (ref.path) throw invalid("The hosted server cannot read paths on your computer. Send the file as base64 or a public url, or use the npm package for local files.");
  if (typeof ref.base64 === "string") {
    const name = typeof ref.name === "string" && ref.name.trim() ? ref.name.trim().slice(0, 200) : "file";
    return { name, type: "", bytes: fromBase64(ref.base64) };
  }
  if (typeof ref.url === "string") {
    const url = publicURL(ref.url);
    if (!url) throw invalid(`Use a public http:// or https:// address, not “${ref.url.slice(0, 80)}”.`);
    let res: Response;
    try {
      res = await fetch(url.toString(), { signal: signal ?? null, redirect: "follow", headers: { "User-Agent": "Tools/1 (+https://tools.harshalsawant.com/developers/)" } });
    } catch {
      throw new ToolError("network", `Could not download ${url.host}. Check that the address is public and try again.`);
    }
    if (!res.ok) throw new ToolError("network", `Downloading ${url.host} failed with status ${res.status}.`);
    const bytes = await readCapped(res.body, HOSTED_LIMITS.fileBytes, "The downloaded file");
    const type = res.headers.get("Content-Type")?.split(";")[0] ?? "";
    return { name: typeof ref.name === "string" && ref.name ? ref.name : nameFromURL(url, type), type, bytes };
  }
  throw invalid('Each file needs "base64" (with "name") or "url".');
}

/** MCP result for a hosted call: a summary, then each file embedded. */
export async function deliverHosted(tool: { id: string; name: string }, result: ToolResult): Promise<McpCallResult> {
  const t = TOOL_MAP[tool.id]!;
  const parts = deliverables(result, "parts");
  const files = parts.length > 20 ? deliverables(result, "single") : parts;
  const content: McpContent[] = [{ type: "text", text: describeResult(t, result, files) }];
  for (const f of files) {
    const uri = `tools://result/${encodeURIComponent(f.name)}`;
    const mimeType = f.type.split(";")[0] || "application/octet-stream";
    if (isText(f) && f.bytes.length <= 512 * 1024) content.push({ type: "resource", resource: { uri, mimeType, text: new TextDecoder().decode(f.bytes) } });
    else content.push({ type: "resource", resource: { uri, mimeType, blob: toBase64(f.bytes) } });
  }
  return {
    content,
    structuredContent: {
      files: files.map((f) => ({ name: f.name, type: f.type.split(";")[0], size: f.bytes.length })),
      report: result.report ?? [],
      ...(result.data !== undefined ? { data: result.data } : {}),
    },
  };
}

export function hostedHost(env: Env): Host {
  useAssetFonts(env);
  return {
    surface: "hosted",
    version,
    tools: hostedTools(),
    limits: HOSTED_LIMITS,
    load: async (id) => {
      const loader = HOSTED_LOADERS[id];
      if (!loader) throw invalid(`${id} is not available on the hosted server.`);
      return loader();
    },
    resolve: resolveHosted,
    deliver: (tool, result) => deliverHosted(tool, result),
  };
}
