import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { TOOL_MAP } from "~/catalog/tools";
import { ERR, MODERN_VERSION, handleMessage } from "~/api/mcp";
import { openapi } from "~/api/openapi";
import { coerceOptions, inputSchema } from "~/api/schema";
import { toolServer } from "~/api/server";
import { HOSTED_TOOL_IDS, LOCAL_TOOL_IDS, hostedTools, localTools } from "~/api/surface";
import { localHost } from "../../packages/cli/src/local";
import { HOSTED_LOADERS } from "../../worker/loaders";
import "./helpers";

const testdata = (name: string) => fileURLToPath(new URL(`../../testdata/${name}`, import.meta.url));
const out = mkdtempSync(join(tmpdir(), "tools-api-"));
afterAll(() => rmSync(out, { recursive: true, force: true }));

const server = toolServer(localHost());
let nextId = 0;
const rpc = (method: string, params: Record<string, unknown> = {}) => handleMessage(server, { jsonrpc: "2.0", id: ++nextId, method, params });
const call = async (name: string, args: Record<string, unknown>) => {
  const reply = await rpc("tools/call", { name, arguments: { outputDir: out, ...args } });
  if (!reply || "error" in reply) throw new Error(JSON.stringify(reply));
  return reply.result as { isError?: boolean; content: { type: string; text?: string }[]; structuredContent: { files: { path: string; size: number }[] } };
};

describe("tool surfaces", () => {
  it("lists only real tools, and every hosted tool has a Worker loader", () => {
    for (const id of LOCAL_TOOL_IDS) expect(TOOL_MAP[id], id).toBeDefined();
    expect(Object.keys(HOSTED_LOADERS).sort()).toEqual([...HOSTED_TOOL_IDS].sort());
  });

  it("builds a schema whose defaults satisfy it", () => {
    for (const tool of localTools()) {
      const schema = inputSchema(tool, "local") as { properties: Record<string, { enum?: unknown[]; default?: unknown; minimum?: number; maximum?: number }> };
      for (const [key, prop] of Object.entries(schema.properties)) {
        if (prop.enum && prop.default !== undefined) expect(prop.enum, `${tool.id}.${key}`).toContain(prop.default);
        if (typeof prop.default === "number" && prop.minimum !== undefined) {
          expect(prop.default, `${tool.id}.${key}`).toBeGreaterThanOrEqual(prop.minimum!);
          expect(prop.default, `${tool.id}.${key}`).toBeLessThanOrEqual(prop.maximum!);
        }
      }
      expect(coerceOptions(tool, {}), tool.id).toBeTypeOf("object");
    }
  });

  it("describes every hosted tool in OpenAPI", () => {
    const doc = openapi(hostedTools(), "1.0.0", "https://example.com") as { paths: Record<string, unknown> };
    expect(Object.keys(doc.paths)).toHaveLength(HOSTED_TOOL_IDS.length + 1);
  });
});

describe("option validation", () => {
  const split = TOOL_MAP.split!;
  it("accepts strings from forms and command lines", () => {
    const o = coerceOptions(TOOL_MAP["page-numbers"]!, { fontSize: "14" });
    expect(o.fontSize).toBe(14);
    expect(coerceOptions(TOOL_MAP.merge!, { addBookmarks: "false" }).addBookmarks).toBe(false);
    expect(coerceOptions(TOOL_MAP["hash-file"]!, { algorithms: "md5, sha1" }).algorithms).toEqual(["md5", "sha1"]);
  });
  it("names the field and the allowed values when something is wrong", () => {
    expect(() => coerceOptions(split, { mode: "halves" })).toThrow(/"mode" must be one of "ranges", "each"/);
    expect(() => coerceOptions(split, { colour: "red" })).toThrow(/no option "colour"/);
    expect(() => coerceOptions(TOOL_MAP.merge!, { addBookmarks: "maybe" })).toThrow(/true or false/);
  });
});

describe("MCP protocol", () => {
  it("negotiates the handshake version", async () => {
    const r = (await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {} })) as { result: { protocolVersion: string } };
    expect(r.result.protocolVersion).toBe("2025-06-18");
    const old = (await rpc("initialize", { protocolVersion: "2023-01-01" })) as { result: { protocolVersion: string } };
    expect(old.result.protocolVersion).toBe("2025-11-25");
  });
  it("answers server/discover and stateless requests", async () => {
    const meta = { _meta: { "io.modelcontextprotocol/protocolVersion": MODERN_VERSION } };
    const d = (await rpc("server/discover", meta)) as { result: { supportedVersions: string[]; resultType: string } };
    expect(d.result.supportedVersions[0]).toBe(MODERN_VERSION);
    const list = (await rpc("tools/list", meta)) as { result: { tools: unknown[]; resultType: string } };
    expect(list.result.resultType).toBe("complete");
    expect(list.result.tools).toHaveLength(LOCAL_TOOL_IDS.length);
  });
  it("rejects unknown versions, methods and tools", async () => {
    const v = (await rpc("tools/list", { _meta: { "io.modelcontextprotocol/protocolVersion": "1900-01-01" } })) as { error: { code: number } };
    expect(v.error.code).toBe(ERR.version);
    expect(((await rpc("sampling/nope")) as { error: { code: number } }).error.code).toBe(ERR.method);
    expect(((await rpc("tools/call", { name: "nope" })) as { error: { code: number } }).error.code).toBe(ERR.params);
    expect(await handleMessage(server, { jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
  });
  it("reports tool failures as results the model can read", async () => {
    const r = await call("split", { files: [{ path: testdata("sample.pdf") }], mode: "halves" });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toMatch(/"mode" must be one of/);
    const missing = await call("merge", { files: [{ path: join(out, "missing.pdf") }, { path: testdata("sample.pdf") }] });
    expect(missing.content[0]!.text).toMatch(/No file at/);
  });
});

describe("local tools", () => {
  const pdf = { path: testdata("sample.pdf") };
  const cases: Record<string, Record<string, unknown>> = {
    merge: { files: [pdf, pdf] },
    split: { files: [pdf], mode: "each" },
    "remove-pages": { files: [pdf], pages: "1" },
    "extract-pages": { files: [pdf], pages: "2-3" },
    rotate: { files: [pdf] },
    crop: { files: [pdf] },
    "n-up": { files: [pdf] },
    booklet: { files: [pdf] },
    compress: { files: [pdf] },
    repair: { files: [pdf] },
    "extract-images": { files: [pdf] },
    flatten: { files: [pdf] },
    "jpg-to-pdf": { files: [{ path: testdata("sample-image.png") }] },
    "clean-image": { files: [{ path: testdata("sample-image.png") }] },
    "word-to-pdf": { files: [{ path: testdata("sample.docx") }] },
    "powerpoint-to-pdf": { files: [{ path: testdata("sample.pptx") }] },
    "excel-to-pdf": { files: [{ name: "t.csv", base64: btoa("a,b\n1,2\n") }] },
    "page-numbers": { files: [pdf] },
    watermark: { files: [pdf] },
    metadata: { files: [pdf], title: "Report" },
    protect: { files: [pdf], userPassword: "s3cret" },
    "fill-form": { files: [{ path: testdata("form.pdf") }] },
    "export-form": { files: [{ path: testdata("form.pdf") }] },
    "pdf-to-word": { files: [pdf] },
    "pdf-to-excel": { files: [pdf] },
    "pdf-to-text": { files: [pdf] },
    "pdf-to-markdown": { files: [pdf] },
    "hash-file": { files: [pdf] },
    "zip-files": { files: [pdf, pdf] },
    base64: { text: "hello" },
    "format-json": { text: '{"a":1}' },
    "csv-to-json": { text: "a,b\n1,2" },
    "json-to-csv": { text: '[{"a":1}]' },
  };

  it("has a case for every local tool except unlock", () => {
    expect(Object.keys(cases).sort()).toEqual(LOCAL_TOOL_IDS.filter((id) => id !== "unlock" && id !== "unzip").sort());
  });

  for (const [name, args] of Object.entries(cases)) {
    it(`runs ${name} and writes its result`, async () => {
      const r = await call(name, args);
      expect(r.isError, r.content[0]?.text).toBeFalsy();
      expect(r.structuredContent.files.length).toBeGreaterThan(0);
      for (const f of r.structuredContent.files) expect(f.size).toBeGreaterThan(0);
    });
  }

  it("unlocks what it protected and unzips what it zipped", async () => {
    const locked = await call("protect", { files: [pdf], userPassword: "s3cret", outputDir: join(out, "lock") });
    const unlocked = await call("unlock", { files: [{ path: locked.structuredContent.files[0]!.path }], password: "s3cret", outputDir: join(out, "lock") });
    expect(unlocked.isError, unlocked.content[0]?.text).toBeFalsy();
    const zip = await call("zip-files", { files: [pdf, { path: testdata("sample.docx") }], outputDir: join(out, "zip") });
    const unzipped = await call("unzip", { files: [{ path: zip.structuredContent.files[0]!.path }], outputDir: join(out, "unzip") });
    expect(unzipped.structuredContent.files.map((f) => f.path.split("/").pop()).sort()).toEqual(["sample.docx", "sample.pdf"]);
  });

  it("never overwrites an existing file", async () => {
    const dir = join(out, "twice");
    await call("rotate", { files: [pdf], outputDir: dir });
    await call("rotate", { files: [pdf], outputDir: dir });
    expect(readdirSync(dir).sort()).toEqual(["sample-rotated-2.pdf", "sample-rotated.pdf"]);
  });
});
