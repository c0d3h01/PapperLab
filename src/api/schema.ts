import type { Field, Tool } from "../catalog/types";
import { invalid } from "../engine/errors";

/*
 * The catalog's form fields, described for programs instead of people.
 * The MCP servers, the HTTP API and the CLI all build their option schemas
 * and validate option values here, so a tool's options are defined once,
 * in src/catalog/tools.ts, for every way of calling it.
 */

export type JsonSchema = Record<string, unknown>;

/** Where a call comes from decides how files are passed in. */
export type Surface = "hosted" | "local";

/** Field types that carry a value in options (asset fields carry a file). */
const optionFields = (tool: Tool) => tool.fields.filter((f) => f.type !== "asset");
const assetFields = (tool: Tool) => tool.fields.filter((f) => f.type === "asset");

function describeField(field: Field, tool: Tool): string {
  const parts = [field.label + "."];
  if (field.help) parts.push(field.help);
  if (field.type === "pages") parts.push('Page list such as "1-3, 5, 8-". Empty means every page.');
  if (field.when) {
    const other = tool.fields.find((f) => f.key === field.when!.key);
    const label = other ? `"${field.when.key}"` : field.when.key;
    if (field.when.equals !== undefined) parts.push(`Only used when ${label} is ${JSON.stringify(field.when.equals)}.`);
    if (field.when.notEquals !== undefined) parts.push(`Not used when ${label} is ${JSON.stringify(field.when.notEquals)}.`);
  }
  return parts.join(" ");
}

/** JSON Schema for one option field. */
export function fieldSchema(field: Field, tool: Tool): JsonSchema {
  const description = describeField(field, tool);
  switch (field.type) {
    case "toggle":
      return { type: "boolean", default: field.default, description };
    case "number":
    case "range":
      return { type: "number", minimum: field.min, maximum: field.max, default: field.default, description };
    case "select":
    case "segment":
    case "cards": {
      const values = field.options.map((o) => o.value);
      const type = values.every((v) => typeof v === "number") ? "number" : "string";
      const labels = field.options.map((o) => `${JSON.stringify(o.value)} = ${o.label}`).join("; ");
      return { type, enum: values, default: field.default, description: `${description} Choices: ${labels}.` };
    }
    case "checks":
      return {
        type: "array",
        items: { type: "string", enum: field.options.map((o) => o.value) },
        uniqueItems: true,
        default: field.default,
        description,
      };
    case "color":
      return { type: "string", pattern: "^#[0-9a-fA-F]{6}$", default: field.default, description: `${description} Hex colour such as #1a1a1a.` };
    case "asset":
      return { type: "object", description };
    default:
      return field.default !== undefined && field.default !== ""
        ? { type: "string", default: field.default, description }
        : { type: "string", description };
  }
}

/** How one file is handed over, per surface. */
export function fileSchema(surface: Surface, accept: string): JsonSchema {
  const kinds = accept ? `Accepted: ${accept.split(",").filter((a) => a.startsWith(".")).join(", ") || accept}.` : "Any file type.";
  const properties: Record<string, JsonSchema> = {
    name: { type: "string", description: "File name with its extension, such as report.pdf. Required with base64." },
    base64: { type: "string", contentEncoding: "base64", description: "The file's bytes, Base64-encoded." },
    url: { type: "string", format: "uri", description: "A public http(s) address to download the file from." },
  };
  if (surface === "local") {
    properties.path = { type: "string", description: "Path of a file on this computer. Preferred over base64." };
  }
  const how = surface === "local" ? "Give a path, a public url, or a name with base64 content." : "Give a public url, or a name with base64 content.";
  return { type: "object", properties, additionalProperties: false, description: `${how} ${kinds}` };
}

/** The full argument schema of a tool: its files plus its options. */
export function inputSchema(tool: Tool, surface: Surface): JsonSchema {
  const properties: Record<string, JsonSchema> = {};
  const required: string[] = [];
  if (tool.maxFiles > 0) {
    const files: JsonSchema = {
      type: "array",
      items: fileSchema(surface, tool.accept),
      minItems: tool.allowNoInput ? 0 : tool.minFiles,
      maxItems: tool.maxFiles,
      description:
        tool.maxFiles === 1
          ? "The input file (exactly one)."
          : `The input files, in order (${tool.allowNoInput ? 0 : tool.minFiles} to ${tool.maxFiles}).`,
    };
    properties.files = files;
    if (!tool.allowNoInput && tool.minFiles > 0) required.push("files");
  }
  for (const f of optionFields(tool)) properties[f.key] = fieldSchema(f, tool);
  for (const f of assetFields(tool)) properties[f.key] = { ...fileSchema(surface, f.accept), description: `${describeField(f, tool)} ${String(fileSchema(surface, f.accept).description)}` };
  if (surface === "local") {
    properties.outputDir = {
      type: "string",
      description: "Folder to write results to. Defaults to the folder of the first input file, or the current folder.",
    };
  }
  return { type: "object", properties, ...(required.length ? { required } : {}), additionalProperties: false };
}

const truthy = new Set(["true", "1", "yes", "on"]);
const falsy = new Set(["false", "0", "no", "off", ""]);

/**
 * Validates untrusted option values against the catalog and fills in
 * defaults. Strings are accepted for every type so form posts and command
 * lines work. Throws a ToolError naming the field and the allowed values.
 */
export function coerceOptions(tool: Tool, raw: Record<string, unknown>): Record<string, unknown> {
  const fields = optionFields(tool);
  const known = new Set([...tool.fields.map((f) => f.key), "files", "outputDir"]);
  const unknown = Object.keys(raw).filter((k) => !known.has(k));
  if (unknown.length) {
    const allowed = fields.map((f) => f.key).join(", ") || "none";
    throw invalid(`${tool.name} has no option ${unknown.map((k) => `"${k}"`).join(", ")}. Options: ${allowed}.`);
  }
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const given = raw[f.key];
    if (given === undefined || given === null) {
      out[f.key] = "default" in f && f.default !== undefined ? (Array.isArray(f.default) ? [...f.default] : f.default) : "";
      continue;
    }
    out[f.key] = coerceField(f, given, tool);
  }
  return out;
}

function coerceField(f: Field, value: unknown, tool: Tool): unknown {
  const bad = (expect: string) => invalid(`${tool.name}: "${f.key}" must be ${expect}.`);
  switch (f.type) {
    case "toggle": {
      if (typeof value === "boolean") return value;
      const s = String(value).trim().toLowerCase();
      if (truthy.has(s)) return true;
      if (falsy.has(s)) return false;
      throw bad("true or false");
    }
    case "number":
    case "range": {
      const n = typeof value === "number" ? value : Number(String(value).trim());
      if (!Number.isFinite(n) || (typeof value === "string" && !value.trim())) throw bad(`a number from ${f.min} to ${f.max}`);
      if (n < f.min || n > f.max) throw bad(`from ${f.min} to ${f.max}`);
      return n;
    }
    case "select":
    case "segment":
    case "cards": {
      const match = f.options.find((o) => String(o.value) === String(value).trim());
      if (!match) throw bad(`one of ${f.options.map((o) => JSON.stringify(o.value)).join(", ")}`);
      return match.value;
    }
    case "checks": {
      const list = Array.isArray(value) ? value.map(String) : String(value).split(",").map((s) => s.trim()).filter(Boolean);
      const allowed = new Set(f.options.map((o) => o.value));
      const wrong = list.filter((v) => !allowed.has(v));
      if (wrong.length) throw bad(`a list from ${[...allowed].map((v) => JSON.stringify(v)).join(", ")}`);
      return [...new Set(list)];
    }
    case "color": {
      const s = String(value).trim();
      if (!/^#[0-9a-f]{6}$/i.test(s)) throw bad("a hex colour such as #1a1a1a");
      return s;
    }
    default:
      if (typeof value === "object") throw bad("text");
      return String(value);
  }
}

/** Keys of a tool's file-valued (asset) fields. */
export const assetKeys = (tool: Tool) => assetFields(tool).map((f) => f.key);
