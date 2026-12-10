import { PDFDocument } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { imageDrawSizes, tokens } from "~/engine/pdf/content";
import { collectGarbage, dedupeStreams, findImages } from "~/engine/pdf/images";
import { merge } from "~/engine/tools/organize";
import { ctx, fixture, load, pageTexts, pdfOf } from "./helpers";

describe("content stream reader", () => {
  it("skips strings, hex strings and inline images", () => {
    const src = "q (a (nested) \\) Do cm) <414243> Tj BI /W 2 /H 1 ID \x00\x01 EI Q\n1 0 0 1 5 5 cm /Im1 Do";
    const ops = [...tokens(new TextEncoder().encode(src))].filter((t) => t.kind === "op").map((t) => (t as { value: string }).value);
    expect(ops).toEqual(["q", "Tj", "EI", "Q", "cm", "Do"]);
  });

  it("finds the largest size each image is drawn at, through form XObjects", async () => {
    const doc = await PDFDocument.create();
    const img = await doc.embedPng(fixture("sample-image.png").bytes);
    doc.addPage([600, 800]).drawImage(img, { x: 10, y: 10, width: 100, height: 50 });
    const second = doc.addPage([600, 800]);
    second.drawImage(img, { x: 10, y: 10, width: 300, height: 150 });
    // Page 2 placed at half size on page 3 through a form XObject.
    const third = doc.addPage([600, 800]);
    const [embedded] = await doc.embedPages([second]);
    third.drawPage(embedded!, { x: 0, y: 0, xScale: 0.5, yScale: 0.5 });
    const saved = await load(await doc.save());
    const sizes = imageDrawSizes(saved);
    const [found] = findImages(saved, saved.getPageIndices());
    const size = sizes.get(found!.ref.toString())!;
    expect(size.width).toBeCloseTo(300);
    expect(size.height).toBeCloseTo(150);
  });
});

describe("stream de-duplication", () => {
  it("folds fonts and images repeated by a merge, keeping the text", async () => {
    const merged = pdfOf(await merge([fixture("sample.pdf"), fixture("sample.pdf")], {}, ctx()));
    const doc = await load(merged.bytes);
    const before = [...doc.context.enumerateIndirectObjects()].length;
    const folded = dedupeStreams(doc);
    collectGarbage(doc);
    const after = [...doc.context.enumerateIndirectObjects()].length;
    expect(folded).toBeGreaterThan(0);
    expect(after).toBeLessThan(before);
    const bytes = await doc.save();
    expect(bytes.length).toBeLessThan(merged.bytes.length);
    expect(await pageTexts(bytes)).toEqual(await pageTexts(merged.bytes));
  });
});
