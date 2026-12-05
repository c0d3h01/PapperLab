import { describe, expect, it } from "vitest";
import { GROUP_MAP, TOOLS, toolHref } from "~/catalog/tools";
import { highlight, search, subsequence, type SearchTool } from "~/lib/search";

const tools: SearchTool[] = TOOLS.map((t) => ({
  id: t.id,
  href: toolHref(t.id),
  name: t.name,
  tagline: t.tagline,
  description: t.description,
  group: t.group,
  groupName: GROUP_MAP[t.group].name,
  icon: t.icon,
  runtime: t.runtime,
  keywords: [t.short, ...t.keywords].join(" ").toLowerCase(),
  input: "PDF",
  files: 1,
  outputs: t.outputs,
}));
const ids = (q: string, g?: Parameters<typeof search>[2]) => search(tools, q, g).map((h) => h.tool.id);

describe("search", () => {
  it("puts a name prefix first", () => {
    expect(ids("merge")[0]).toBe("merge");
    expect(ids("compress")[0]).toBe("compress");
  });
  it("matches keywords, like combine for merge", () => {
    expect(ids("combine")).toContain("merge");
  });
  it("needs every word to match", () => {
    const r = ids("pdf word");
    expect(r).toContain("pdf-to-word");
    expect(r).toContain("word-to-pdf");
    expect(r).not.toContain("merge");
  });
  it("matches words, not the middle of words", () => {
    expect(ids("word")).not.toContain("protect");
  });
  it("forgives dropped letters in a name", () => {
    expect(subsequence("cmprs", "compresspdf")).toBe(true);
    expect(ids("cmprs")).toContain("compress");
  });
  it("filters by group", () => {
    const r = search(tools, "pdf", "security");
    expect(r.length).toBeGreaterThan(0);
    expect(r.every((h) => h.tool.group === "security")).toBe(true);
  });
  it("returns nothing for nonsense", () => {
    expect(ids("zzqxv")).toEqual([]);
  });
});

describe("highlight", () => {
  it("marks every match, case-insensitively", () => {
    expect(highlight("PDF to Word", "word")).toEqual([
      { text: "PDF to ", match: false },
      { text: "Word", match: true },
    ]);
  });
  it("returns the text unmarked for an empty query", () => {
    expect(highlight("Merge PDF", " ")).toEqual([{ text: "Merge PDF", match: false }]);
  });
});
