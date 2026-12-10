import { TOOL_MAP } from "../../../src/catalog/tools";
import type { Field, Tool } from "../../../src/catalog/types";
import { callTool, describeResult, errorMessage } from "../../../src/api/call";
import { readArguments, toolServer } from "../../../src/api/server";
import { LOCAL_TOOL_IDS } from "../../../src/api/surface";
import { LOCAL_LIMITS, VERSION, localHost, writeResult } from "./local";
import { serveStdio } from "./stdio";

const HELP = `Tools ${VERSION}: PDF, Office and file tools that run on your computer.

Usage
  tools <tool> <files…> [--option value …] [-o folder]   Run a tool
  tools list [--json]                                    List the tools
  tools help <tool>                                      Show a tool's options
  tools mcp                                              Start an MCP server on stdio

Examples
  tools merge a.pdf b.pdf -o out
  tools split report.pdf --mode each
  tools word-to-pdf letter.docx
  tools protect contract.pdf --userPassword s3cret
  tools hash-file installer.dmg --algorithms sha256,md5

Files never leave this computer. More at https://tools.harshalsawant.com/developers/`;

const fail = (message: string, code = 2): never => {
  process.stderr.write(`${message}\n`);
  process.exit(code);
};

function optionHelp(f: Field): string {
  let kind = "";
  switch (f.type) {
    case "toggle":
      kind = `true|false (default ${f.default})`;
      break;
    case "number":
    case "range":
      kind = `${f.min}–${f.max} (default ${f.default})`;
      break;
    case "select":
    case "segment":
    case "cards":
      kind = `${f.options.map((o) => o.value).join("|")} (default ${f.default})`;
      break;
    case "checks":
      kind = `comma list of ${f.options.map((o) => o.value).join(",")} (default ${f.default.join(",")})`;
      break;
    case "asset":
      kind = "a file path";
      break;
    default:
      kind = "default" in f && f.default ? `text (default ${f.default})` : "text";
  }
  const when = f.when ? ` [when ${f.when.key}${f.when.equals !== undefined ? `=${f.when.equals}` : `≠${f.when.notEquals}`}]` : "";
  return `  --${f.key}  ${kind}${when}\n      ${f.label}.${f.help ? ` ${f.help}` : ""}`;
}

function toolHelp(tool: Tool): string {
  const files = tool.maxFiles === 0 ? "no files" : tool.maxFiles === 1 ? "one file" : `${tool.allowNoInput ? 0 : tool.minFiles}–${tool.maxFiles} files`;
  return `${tool.name} (${tool.id}): ${tool.tagline}\n\n${tool.description}\n\nTakes ${files}${tool.accept ? ` (${tool.accept.split(",").filter((a) => a.startsWith(".")).join(" ")})` : ""}.\n\nOptions\n${tool.fields.map(optionHelp).join("\n") || "  none"}\n  -o, --out  folder for results (default: current folder)\n  --json     print the result as JSON`;
}

/** Splits argv into positional files and --key value options. */
function parseArgs(argv: string[]) {
  const positional: string[] = [];
  const options: Record<string, unknown> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--") {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (arg === "-o") {
      options.out = argv[++i];
      continue;
    }
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }
    const eq = arg.indexOf("=");
    const key = arg.slice(2, eq === -1 ? undefined : eq);
    if (eq !== -1) options[key] = arg.slice(eq + 1);
    else if (key.startsWith("no-")) options[key.slice(3)] = false;
    else if (argv[i + 1] === undefined || argv[i + 1]!.startsWith("--")) options[key] = true;
    else options[key] = argv[++i];
  }
  return { positional, options };
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (!command || command === "help" && !rest.length || command === "--help" || command === "-h") {
    console.log(HELP);
    return;
  }
  if (command === "--version" || command === "-v") {
    console.log(VERSION);
    return;
  }
  if (command === "mcp") {
    await serveStdio(toolServer(localHost()));
    return;
  }
  if (command === "list") {
    const tools = LOCAL_TOOL_IDS.map((id) => TOOL_MAP[id]!);
    if (rest.includes("--json")) console.log(JSON.stringify(tools.map((t) => ({ id: t.id, name: t.name, group: t.group, tagline: t.tagline })), null, 2));
    else for (const t of tools) console.log(`${t.id.padEnd(20)} ${t.tagline}`);
    return;
  }
  if (command === "help") {
    const tool = TOOL_MAP[rest[0]!];
    if (!tool || !(LOCAL_TOOL_IDS as readonly string[]).includes(tool.id)) fail(`Unknown tool “${rest[0]}”. Run “tools list”.`);
    console.log(toolHelp(tool!));
    return;
  }

  const tool = TOOL_MAP[command];
  if (!tool || !(LOCAL_TOOL_IDS as readonly string[]).includes(tool.id)) fail(`Unknown tool or command “${command}”. Run “tools list” or “tools --help”.`);
  const { positional, options } = parseArgs(rest);
  if (options.help === true) {
    console.log(toolHelp(tool!));
    return;
  }
  const json = options.json === true;
  const out = typeof options.out === "string" ? options.out : process.cwd();
  delete options.json;
  delete options.out;

  const host = localHost();
  try {
    const args = { ...options, files: positional.map((p) => (p.includes("://") ? { url: p } : { path: p })) };
    const input = await readArguments(host, tool!, args);
    const result = await callTool(tool!, await host.load(tool!.id), input, LOCAL_LIMITS);
    const written = await writeResult(result, out);
    if (json) {
      console.log(JSON.stringify({ tool: tool!.id, files: written.map((w) => ({ path: w.path, size: w.file.bytes.length })), report: result.report ?? [], text: result.text, data: result.data }, null, 2));
    } else {
      console.log(describeResult(tool!, result, []).replace(/^.*finished\.\n?/, ""));
      for (const w of written) console.log(w.path);
    }
  } catch (e) {
    const { code, message } = errorMessage(e);
    if (json) console.log(JSON.stringify({ error: { code, message } }));
    fail(message, 1);
  }
}

void main();
