import { describe, expect, it } from "vitest";
import { readDocx } from "~/engine/office/docx";
import { readXlsx } from "~/engine/office/xlsx";
import { pdfToExcel, pdfToMarkdown, pdfToText, pdfToWord } from "~/engine/tools/convert";
import { wordToPdf } from "~/engine/tools/office";
import { asInput, ctx, fixture, pdfOf } from "./helpers";

const sample = fixture("sample.pdf");

describe("PDF → text formats", () => {
  it("extracts text with page markers", async () => {
    const out = await pdfToText([sample], { pageMarkers: true }, ctx());
    const text = new TextDecoder().decode(out.files[0]!.bytes);
    expect(text).toMatch(/^--- Page 1 ---/);
    expect(text).toContain("Quarterly Field Report");
    expect(text.match(/--- Page \d+ ---/g)).toHaveLength(4);
  });

  it("honours a page selection", async () => {
    const out = await pdfToText([sample], { pages: "2-3", pageMarkers: true }, ctx());
    const text = new TextDecoder().decode(out.files[0]!.bytes);
    expect(text.match(/--- Page \d+ ---/g)).toEqual(["--- Page 2 ---", "--- Page 3 ---"]);
  });

  it("builds Markdown with headings", async () => {
    const out = await pdfToMarkdown([sample], {}, ctx());
    const md = new TextDecoder().decode(out.files[0]!.bytes);
    expect(md).toMatch(/^# .+/m);
  });

  it("round-trips Word: DOCX → PDF → DOCX keeps headings and text", async () => {
    const pdf = pdfOf(await wordToPdf([fixture("sample.docx")], { paper: "auto" }, ctx()));
    const out = await pdfToWord([asInput(pdf)], {}, ctx());
    const docx = readDocx(out.files[0]!.bytes);
    const paras = docx.blocks.flatMap((b) => (b.kind === "para" ? [b.spans.map((s) => s.text).join("")] : []));
    expect(paras).toContain("PaperLab Field Notes");
    expect(paras.some((p) => p.includes("Page breaks and headings should survive conversion."))).toBe(true);
    expect(docx.blocks.some((b) => b.kind === "pagebreak")).toBe(true);
  });

  it("writes one worksheet per page", async () => {
    const out = await pdfToExcel([sample], { format: "xlsx" }, ctx());
    const sheets = readXlsx(out.files[0]!.bytes);
    expect(sheets).toHaveLength(4);
    expect(sheets[0]!.name).toBe("Page 1");
    expect(sheets[0]!.rows.flat().join(" ")).toContain("Quarterly");
  });
});
