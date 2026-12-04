import { readFileSync } from "node:fs";
import { PDFDocument } from "@cantoo/pdf-lib";
import UPNG from "@cantoo/pdf-lib/upng";
import { describe, expect, it } from "vitest";
import { cleanScan, extractImages, imagesToPdf, placeImage, repair, setQpdfLoader } from "~/engine/tools/images";
import { asInput, ctx, fixture, load, pdfOf } from "./helpers";

const png = fixture("sample-image.png", "image/png");

setQpdfLoader(async () => {
  const mod = (await import("@neslinesli93/qpdf-wasm")).default as unknown as (o: object) => Promise<never>;
  const wasm = new URL("../../node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm", import.meta.url);
  return mod({ wasmBinary: readFileSync(wasm), noInitialRun: true, print: () => {}, printErr: () => {} });
});

describe("placeImage", () => {
  it("sizes the page from DPI when fitting", () => {
    const p = placeImage(960, 480, { pageSize: "fit", dpi: 96, margin: 10 });
    expect(p.pageW).toBeCloseTo(720 + 20);
    expect(p.pageH).toBeCloseTo(360 + 20);
  });
  it("turns paper landscape for wide images and centres", () => {
    const p = placeImage(2000, 1000, { pageSize: "a4", orientation: "auto", margin: 0 });
    expect(p.pageW).toBeGreaterThan(p.pageH);
    expect(p.x).toBeCloseTo((p.pageW - p.w) / 2);
  });
});

describe("cleanScan", () => {
  it("whitens a grey background", () => {
    const px = new Uint8Array(4 * 100);
    for (let i = 0; i < 100; i++) px.set(i < 10 ? [20, 20, 20, 255] : [190, 185, 180, 255], i * 4);
    cleanScan(px, { grayscale: true, contrast: 1, whiten: true });
    expect(px[99 * 4]).toBeGreaterThan(245);
    expect(px[0]).toBeLessThan(30);
  });
});

describe("image conversions", () => {
  it("embeds PNG pages and extracts them back losslessly", async () => {
    const result = await imagesToPdf([png, png], { pageSize: "fit" }, ctx());
    const doc = await load(pdfOf(result).bytes);
    expect(doc.getPageCount()).toBe(2);

    const extracted = await extractImages([asInput(pdfOf(result))], { minSize: 32 }, ctx());
    const pngs = extracted.files.filter((f) => f.name.endsWith(".png"));
    // Each embedPng call creates its own image object.
    expect(pngs.length).toBe(2);
    const original = UPNG.toRGBA8(UPNG.decode(png.bytes.buffer as ArrayBuffer))[0]!;
    const back = UPNG.toRGBA8(UPNG.decode(pngs[0]!.bytes.buffer.slice(0) as ArrayBuffer))[0]!;
    expect(new Uint8Array(back)).toEqual(new Uint8Array(original));
    expect(extracted.files.some((f) => f.name.endsWith(".zip"))).toBe(true);
  });

  it("extracts JPEGs byte for byte", async () => {
    const doc = await PDFDocument.create();
    // A minimal baseline JPEG (1x1 grey) generated offline.
    const tiny = Uint8Array.from(
      atob(
        "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==",
      ),
      (c) => c.charCodeAt(0),
    );
    const img = await doc.embedJpg(tiny);
    doc.addPage([100, 100]).drawImage(img, { x: 0, y: 0, width: 100, height: 100 });
    const bytes = await doc.save();
    const out = await extractImages([{ name: "j.pdf", type: "application/pdf", bytes }], { minSize: 0 }, ctx());
    expect(out.files).toHaveLength(1);
    expect(out.files[0]!.name).toMatch(/\.jpg$/);
    expect(out.files[0]!.bytes).toEqual(tiny);
  });

  it("finds the fixture's chart and honours the size limit", async () => {
    const out = await extractImages([fixture("sample.pdf")], { minSize: 32 }, ctx());
    expect(out.files[0]!.name).toBe("sample-p1-001.png");
    await expect(extractImages([fixture("sample.pdf")], { minSize: 1000 }, ctx())).rejects.toThrow(/smaller than 1000px/);
  });
});

describe("repair", () => {
  it("rebuilds a file with a broken xref table", async () => {
    const original = fixture("sample.pdf").bytes;
    const text = new TextDecoder("latin1").decode(original);
    const xref = text.lastIndexOf("startxref");
    const bytes = Uint8Array.from(text.slice(0, xref) + "startxref\n999999\n%%EOF\n", (c) => c.charCodeAt(0));
    const result = await repair([{ name: "broken.pdf", type: "application/pdf", bytes }], {}, ctx());
    const doc = await load(pdfOf(result).bytes);
    expect(doc.getPageCount()).toBe(4);
    // This qpdf build gives up on a missing xref; pdf-lib's object scan recovers it.
    expect(result.report?.some((r) => /pdf-lib re-parsed/.test(r.value))).toBe(true);
  });

  it("normalises a healthy file through qpdf", async () => {
    const result = await repair([fixture("sample.pdf")], {}, ctx());
    expect(result.report?.some((r) => /qpdf rewrote/.test(r.value))).toBe(true);
    expect((await load(pdfOf(result).bytes)).getPageCount()).toBe(4);
  });
});
