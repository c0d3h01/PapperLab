import type { Tool } from "../catalog/types";
import { ToolError, invalid } from "../engine/errors";
import type { InputFile, OutputFile, ToolResult, ToolRun } from "../engine/types";
import { MIME, formatBytes } from "../engine/util/files";
import { assetKeys, coerceOptions } from "./schema";

/*
 * One tool call, the same for the hosted server, the HTTP API and the CLI.
 * Each surface resolves file references its own way (upload, URL, path)
 * and hands over plain bytes; this checks counts and sizes, validates the
 * options against the catalog and runs the tool under a deadline.
 */

export interface Limits {
  /** Largest single input file, in bytes. */
  fileBytes: number;
  /** Largest total of all inputs, in bytes. */
  totalBytes: number;
  /** Wall-clock deadline for the tool, in milliseconds. */
  timeoutMs: number;
}

export interface CallInput {
  files: InputFile[];
  assets: Record<string, InputFile>;
  options: Record<string, unknown>;
}

export async function callTool(tool: Tool, run: ToolRun, input: CallInput, limits: Limits, signal?: AbortSignal): Promise<ToolResult> {
  const { files, assets } = input;
  if (tool.maxFiles === 0 && files.length) throw invalid(`${tool.name} takes no files.`);
  if (!tool.allowNoInput && files.length < tool.minFiles) {
    throw invalid(tool.minFiles === 1 ? `${tool.name} needs a file.` : `${tool.name} needs at least ${tool.minFiles} files.`);
  }
  if (files.length > tool.maxFiles) throw invalid(`${tool.name} takes at most ${tool.maxFiles} file${tool.maxFiles === 1 ? "" : "s"}.`);
  let total = 0;
  for (const f of [...files, ...Object.values(assets)]) {
    if (f.bytes.length > limits.fileBytes) {
      throw new ToolError("too_large", `“${f.name}” is ${formatBytes(f.bytes.length)}; the limit here is ${formatBytes(limits.fileBytes)} per file. Use the npm package to work on larger files on your own computer.`);
    }
    total += f.bytes.length;
  }
  if (total > limits.totalBytes) {
    throw new ToolError("too_large", `The files add up to ${formatBytes(total)}; the limit here is ${formatBytes(limits.totalBytes)} per call.`);
  }
  for (const key of assetKeys(tool)) {
    const field = tool.fields.find((f) => f.key === key);
    if (field?.required && !assets[key] && whenMatches(field.when, input.options)) {
      throw invalid(`${tool.name} needs a file for "${key}" (${field.label}).`);
    }
  }
  const options = coerceOptions(tool, input.options);

  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), limits.timeoutMs);
  const onAbort = () => timeout.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const work = run(files, options, { progress: () => {}, signal: timeout.signal, assets });
    const expired = new Promise<never>((_, reject) =>
      timeout.signal.addEventListener("abort", () =>
        reject(
          signal?.aborted
            ? new ToolError("cancelled", "Cancelled.")
            : new ToolError("too_large", `${tool.name} took longer than ${Math.round(limits.timeoutMs / 1000)} seconds. Try a smaller file, or use the npm package on your own computer.`),
        ),
      ),
    );
    return await Promise.race([work, expired]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

function whenMatches(when: { key: string; equals?: unknown; notEquals?: unknown } | undefined, options: Record<string, unknown>): boolean {
  if (!when) return true;
  const v = options[when.key];
  if (when.equals !== undefined) return v === when.equals;
  if (when.notEquals !== undefined) return v !== when.notEquals;
  return true;
}

/**
 * The files worth handing back. Tools add a ZIP of everything when they
 * produce several files; callers that can take many files get the parts,
 * callers that want one download get the ZIP.
 */
export function deliverables(result: ToolResult, prefer: "parts" | "single"): OutputFile[] {
  const files = result.files;
  const last = files[files.length - 1];
  const hasBundle = files.length > 1 && last?.type === MIME.zip;
  if (!hasBundle) return files;
  return prefer === "single" ? [last] : files.slice(0, -1);
}

/** A plain-text account of a result, for people and language models. */
export function describeResult(tool: Tool, result: ToolResult, files: OutputFile[]): string {
  const lines: string[] = [];
  lines.push(`${tool.name} finished.`);
  for (const f of files) lines.push(`- ${f.name} (${formatBytes(f.bytes.length)})`);
  for (const r of result.report ?? []) lines.push(`${r.label}: ${r.value}`);
  if (result.text) lines.push("", result.text);
  return lines.join("\n");
}

/** Whether a file can be shown inline as text. */
export function isText(f: OutputFile): boolean {
  return /^text\/|^application\/json/.test(f.type) || /\.(txt|md|csv|json|svg|html?)$/i.test(f.name);
}

export function errorMessage(e: unknown): { code: string; message: string } {
  if (e instanceof ToolError) return { code: e.code, message: e.message };
  return { code: "failed", message: "The tool could not finish this file. Check that it opens elsewhere, or try Repair PDF first." };
}
