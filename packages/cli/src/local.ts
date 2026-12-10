import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Tool } from "../../../src/catalog/types";
import { type Limits, deliverables, describeResult, isText } from "../../../src/api/call";
import { type McpCallResult, type McpContent, fromBase64 } from "../../../src/api/mcp";
import type { FileRef, Host } from "../../../src/api/server";
import { localTools } from "../../../src/api/surface";
import { ToolError, invalid } from "../../../src/engine/errors";
import { setFontLoader } from "../../../src/engine/fonts";
import { setPdfjs } from "../../../src/engine/pdf/pdfjs";
import { MAIN_TOOLS, WORKER_TOOLS } from "../../../src/engine/registry";
import { setQpdfLoader } from "../../../src/engine/tools/images";
import type { InputFile, OutputFile, ToolResult, ToolRun } from "../../../src/engine/types";

/*
 * The engine on the person's own computer. Files are read from disk and
 * results written back to disk; nothing is uploaded. The only network use
 * is a one-time download of a Noto font when a document needs non-Latin
 * glyphs, cached under ~/.cache/tools.
 */

import { version } from "../package.json";

export const VERSION = version;
const SITE = "https://tools.harshalsawant.com";

export const LOCAL_LIMITS: Limits = {
  fileBytes: 1024 * 1024 * 1024,
  totalBytes: 2 * 1024 * 1024 * 1024,
  timeoutMs: 10 * 60_000,
};

const require = createRequire(import.meta.url);
let ready = false;

/** Points pdf.js, qpdf and the font loader at Node-friendly sources. */
export function setupNode() {
  if (ready) return;
  ready = true;
  const pdfjsRoot = dirname(require.resolve("pdfjs-dist/package.json"));
  setPdfjs(async () => (await import("pdfjs-dist/legacy/build/pdf.mjs")) as never, `${pdfjsRoot}/`);
  setQpdfLoader(async () => {
    const wasm = join(dirname(require.resolve("@neslinesli93/qpdf-wasm")), "qpdf.wasm");
    const mod = (await import("@neslinesli93/qpdf-wasm")).default as unknown as (o: object) => Promise<never>;
    return mod({ locateFile: () => wasm, noInitialRun: true, print: () => {}, printErr: () => {} });
  });
  const cache = join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "tools", "fonts");
  setFontLoader(async (file) => {
    const local = join(cache, file);
    try {
      return new Uint8Array(await readFile(local));
    } catch {
      // not cached yet
    }
    const res = await fetch(`${SITE}/vendor/fonts/${file}`).catch(() => null);
    if (!res?.ok) throw new ToolError("network", `The font ${file} is needed for this text and could not be downloaded. Connect to the internet once and try again.`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    await mkdir(cache, { recursive: true });
    await writeFile(local, bytes).catch(() => {});
    return bytes;
  });
}

export function loadTool(id: string): Promise<ToolRun> {
  const loader = WORKER_TOOLS[id] ?? MAIN_TOOLS[id];
  if (!loader) throw invalid(`Unknown tool: ${id}`);
  return loader();
}

/** Reads a file reference: a path, a URL or inline Base64. */
export async function resolveLocal(ref: FileRef, signal?: AbortSignal): Promise<InputFile> {
  if (typeof ref.path === "string" && ref.path) {
    const path = resolve(ref.path.startsWith("file://") ? fileURLToPath(ref.path) : ref.path.replace(/^~(?=$|\/)/, homedir()));
    let info;
    try {
      info = await stat(path);
    } catch {
      throw invalid(`No file at ${path}. Check the path and try again.`);
    }
    if (!info.isFile()) throw invalid(`${path} is a folder, not a file.`);
    return { name: basename(path), type: "", bytes: new Uint8Array(await readFile(path)) };
  }
  if (typeof ref.base64 === "string") return { name: ref.name?.trim() || "file", type: "", bytes: fromBase64(ref.base64) };
  if (typeof ref.url === "string") {
    let url: URL;
    try {
      url = new URL(ref.url);
    } catch {
      throw invalid(`“${ref.url}” is not a web address.`);
    }
    if (url.protocol === "file:") return resolveLocal({ path: fileURLToPath(url) });
    if (url.protocol !== "http:" && url.protocol !== "https:") throw invalid("Use an http(s) address.");
    const res = await fetch(url, { signal: signal ?? null }).catch(() => null);
    if (!res?.ok) throw new ToolError("network", `Could not download ${url.host}${res ? ` (status ${res.status})` : ""}.`);
    const last = decodeURIComponent(url.pathname.split("/").pop() ?? "");
    return { name: ref.name || (extname(last) ? last : "download"), type: res.headers.get("Content-Type") ?? "", bytes: new Uint8Array(await res.arrayBuffer()) };
  }
  throw invalid('Each file needs "path", "url", or "name" with "base64".');
}

/** A path that does not overwrite anything: report.pdf, report-2.pdf, … */
async function freePath(dir: string, name: string): Promise<string> {
  const ext = extname(name);
  const stem = name.slice(0, name.length - ext.length);
  for (let n = 1; ; n++) {
    const candidate = join(dir, n === 1 ? name : `${stem}-${n}${ext}`);
    try {
      await stat(candidate);
    } catch {
      return candidate;
    }
  }
}

export interface Written {
  path: string;
  file: OutputFile;
}

/** Writes a result's files and returns where they went. */
export async function writeResult(result: ToolResult, folder: string): Promise<Written[]> {
  const outDir = resolve(folder);
  await mkdir(outDir, { recursive: true });
  const parts = deliverables(result, "parts");
  const files = parts.length > 20 ? deliverables(result, "single") : parts;
  const out: Written[] = [];
  for (const file of files) {
    const path = await freePath(outDir, basename(file.name));
    await writeFile(path, file.bytes);
    out.push({ path, file });
  }
  return out;
}

export function outputDirFor(args: Record<string, unknown>): string {
  if (typeof args.outputDir === "string" && args.outputDir) return resolve(args.outputDir.replace(/^~(?=$|\/)/, homedir()));
  const first = Array.isArray(args.files) ? args.files[0] : undefined;
  const path = typeof first === "string" && !first.includes("://") ? first : (first as FileRef | undefined)?.path;
  return path ? dirname(resolve(path.replace(/^~(?=$|\/)/, homedir()))) : process.cwd();
}

async function deliverLocal(tool: Tool, result: ToolResult, args: Record<string, unknown>): Promise<McpCallResult> {
  const written = await writeResult(result, outputDirFor(args));
  const content: McpContent[] = [{ type: "text", text: describeResult(tool, result, []) + "\n\nWritten:\n" + written.map((w) => `- ${w.path}`).join("\n") }];
  for (const w of written) {
    content.push({ type: "resource_link", uri: pathToFileURL(w.path).href, name: basename(w.path), mimeType: w.file.type.split(";")[0], size: w.file.bytes.length });
    // Text results (PDF to text or Markdown, CSV, JSON) are also shown inline so a model can read them.
    if (isText(w.file) && w.file.bytes.length <= 100 * 1024) content.push({ type: "text", text: new TextDecoder().decode(w.file.bytes) });
  }
  return {
    content,
    structuredContent: {
      files: written.map((w) => ({ path: w.path, name: basename(w.path), type: w.file.type.split(";")[0], size: w.file.bytes.length })),
      report: result.report ?? [],
      ...(result.data !== undefined ? { data: result.data } : {}),
    },
  };
}

export function localHost(): Host {
  setupNode();
  return { surface: "local", version: VERSION, tools: localTools(), limits: LOCAL_LIMITS, load: loadTool, resolve: resolveLocal, deliver: deliverLocal };
}
