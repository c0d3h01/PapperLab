import type { Tool } from "../catalog/types";
import { ToolError, invalid } from "../engine/errors";
import type { InputFile, ToolResult, ToolRun } from "../engine/types";
import { type Limits, callTool, errorMessage } from "./call";
import { ERR, type McpCallResult, McpError, type McpServer, type McpToolInfo } from "./mcp";
import { type Surface, assetKeys, inputSchema } from "./schema";

/*
 * Turns the catalog into an MCP server. The hosted Worker and the npm
 * package differ only in how they read files in and hand results back,
 * which each passes in as a Host.
 */

/** A file reference as a client sends it. */
export interface FileRef {
  name?: string;
  base64?: string;
  url?: string;
  path?: string;
}

export interface Host {
  surface: Surface;
  version: string;
  tools: Tool[];
  limits: Limits;
  load: (id: string) => Promise<ToolRun>;
  resolve: (ref: FileRef, signal?: AbortSignal) => Promise<InputFile>;
  deliver: (tool: Tool, result: ToolResult, args: Record<string, unknown>) => Promise<McpCallResult>;
}

const SITE = "https://tools.harshalsawant.com";

export function describeTool(tool: Tool, surface: Surface): string {
  const parts = [tool.description];
  if (tool.outputs.length) parts.push(`Returns: ${tool.outputs.join("; ")}.`);
  if (tool.tips?.length) parts.push(tool.tips.join(" "));
  if (surface === "hosted") parts.push("Files are processed in memory and never stored.");
  return parts.join(" ");
}

export function mcpTools(host: Host): McpToolInfo[] {
  return host.tools.map((tool) => ({
    name: tool.id,
    title: tool.name,
    description: describeTool(tool, host.surface),
    inputSchema: inputSchema(tool, host.surface),
    annotations: {
      title: tool.name,
      readOnlyHint: host.surface === "hosted",
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  }));
}

/** Splits MCP arguments into files, asset files and options. */
export async function readArguments(host: Host, tool: Tool, args: Record<string, unknown>, signal?: AbortSignal) {
  const refs = args.files === undefined ? [] : args.files;
  if (!Array.isArray(refs)) throw invalid('"files" must be a list of files.');
  const files: InputFile[] = [];
  for (const ref of refs) files.push(await host.resolve(asRef(ref), signal));
  const assets: Record<string, InputFile> = {};
  const assetSet = new Set(assetKeys(tool));
  const options: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(args)) {
    if (key === "files" || key === "outputDir") continue;
    if (assetSet.has(key)) {
      if (value !== undefined && value !== null) assets[key] = await host.resolve(asRef(value), signal);
    } else options[key] = value;
  }
  return { files, assets, options };
}

function asRef(value: unknown): FileRef {
  if (typeof value === "string") return value.includes("://") ? { url: value } : { path: value };
  if (!value || typeof value !== "object") throw invalid("Each file must be an object such as {\"url\": \"https://…\"}.");
  return value as FileRef;
}

export function toolServer(host: Host): McpServer {
  const byId = new Map(host.tools.map((t) => [t.id, t]));
  const listed = mcpTools(host);
  return {
    info: { name: "tools", title: "Tools", version: host.version, websiteUrl: SITE },
    instructions:
      host.surface === "hosted"
        ? `PDF, Office and file tools from ${SITE}. Pass files as {"url": "https://…"} or {"name": "a.pdf", "base64": "…"}. ` +
          `Results come back as embedded files. Limits: ${Math.round(host.limits.fileBytes / 1048576)} MB per file, ${Math.round(host.limits.totalBytes / 1048576)} MB per call. Nothing is stored.`
        : `PDF, Office and file tools running on this computer. Pass files as {"path": "/abs/path/file.pdf"}. ` +
          "Results are written next to the first input (or to outputDir) and their paths are returned. Files never leave this computer.",
    tools: () => listed,
    async call(name, args, signal) {
      const tool = byId.get(name);
      if (!tool) throw new McpError(ERR.params, `Unknown tool: ${name}`);
      try {
        const input = await readArguments(host, tool, args, signal);
        const run = await host.load(tool.id);
        const result = await callTool(tool, run, input, host.limits, signal);
        return await host.deliver(tool, result, args);
      } catch (e) {
        if (e instanceof McpError) throw e;
        if (!(e instanceof ToolError)) console.error(`tool ${name} failed:`, e instanceof Error ? e.message : e);
        const { code, message } = errorMessage(e);
        return { content: [{ type: "text", text: message }], structuredContent: { error: { code, message } }, isError: true };
      }
    },
  };
}
