import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import type { TextItem } from "pdfjs-dist/types/src/display/api";
import { ToolError, needPassword } from "../errors";
import type { InputFile } from "../types";

/*
 * pdf.js access for tools that need rendering or text positions. In the
 * browser pdf.js parses in its own worker; assets (CMaps, standard fonts,
 * JPEG 2000/JBIG2 wasm, ICC profiles) are self-hosted under /vendor/pdfjs.
 */

type PdfjsModule = typeof import("pdfjs-dist");

let loader: () => Promise<PdfjsModule> = async () => {
  const mod = await import("pdfjs-dist");
  mod.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.mjs";
  return mod;
};
let assetBase = "/vendor/pdfjs/";
let cached: Promise<PdfjsModule> | null = null;

/** Tests swap in the legacy Node build. */
export function setPdfjs(fn: () => Promise<PdfjsModule>, base?: string) {
  loader = fn;
  cached = null;
  if (base !== undefined) assetBase = base;
}

export function pdfjs(): Promise<PdfjsModule> {
  return (cached ??= loader());
}

export interface OpenedPdf {
  doc: PDFDocumentProxy;
  close: () => Promise<void>;
}

export async function openPdfjs(input: InputFile | Uint8Array, password?: unknown): Promise<OpenedPdf> {
  const lib = await pdfjs();
  const bytes = input instanceof Uint8Array ? input : input.bytes;
  const pw = typeof password === "string" && password ? password : undefined;
  const task = lib.getDocument({
    // pdf.js transfers the buffer to its worker; give it a copy.
    data: bytes.slice(),
    password: pw,
    cMapUrl: `${assetBase}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${assetBase}standard_fonts/`,
    wasmUrl: `${assetBase}wasm/`,
    iccUrl: `${assetBase}iccs/`,
    isEvalSupported: false,
    verbosity: 0,
  });
  try {
    const doc = await task.promise;
    return { doc, close: () => task.destroy() };
  } catch (e) {
    await task.destroy().catch(() => {});
    const name = (e as { name?: string })?.name;
    if (name === "PasswordException") throw needPassword(Boolean(pw));
    if (name === "InvalidPDFException") throw new ToolError("not_pdf", "This file is not a readable PDF. Try Repair PDF first.");
    throw new ToolError("damaged", "pdf.js could not read this file. Try Repair PDF first.");
  }
}

/* --------------------------------------------------------------- render */

export type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;

export function makeCanvas(w: number, h: number): AnyCanvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

/** Hard cap so huge pages at high DPI do not exhaust memory (≈ 40 MP). */
const MAX_PIXELS = 40_000_000;

export async function renderPage(page: PDFPageProxy, dpi: number, { background = "#ffffff", annotations = true } = {}) {
  let scale = dpi / 72;
  const base = page.getViewport({ scale: 1 });
  if (base.width * base.height * scale * scale > MAX_PIXELS) scale = Math.sqrt(MAX_PIXELS / (base.width * base.height));
  const viewport = page.getViewport({ scale });
  const canvas = makeCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({
    canvas: canvas as HTMLCanvasElement,
    canvasContext: ctx as CanvasRenderingContext2D,
    viewport,
    background,
    annotationMode: annotations ? 2 /* ENABLE_FORMS: draw widget appearances */ : 0,
  }).promise;
  return { canvas, scale, width: canvas.width, height: canvas.height };
}

export async function canvasBytes(canvas: AnyCanvas, type: "image/jpeg" | "image/png" | "image/webp", quality?: number): Promise<Uint8Array> {
  const blob =
    "convertToBlob" in canvas
      ? await canvas.convertToBlob({ type, quality })
      : await new Promise<Blob>((resolve, reject) => (canvas as HTMLCanvasElement).toBlob((b) => (b ? resolve(b) : reject(new Error("encode failed"))), type, quality));
  return new Uint8Array(await blob.arrayBuffer());
}

/* ----------------------------------------------------------------- text */

export interface TextRun {
  text: string;
  /** Left, baseline and width in PDF points, origin top-left of the displayed page. */
  x: number;
  y: number;
  w: number;
  size: number;
  font: string;
  bold: boolean;
  italic: boolean;
}

export interface PageText {
  width: number;
  height: number;
  runs: TextRun[];
}

/** Text runs with display-space positions (rotation and crop applied). */
export async function pageText(page: PDFPageProxy): Promise<PageText> {
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent({ includeMarkedContent: false });
  const styles = content.styles as Record<string, { fontFamily?: string }>;
  const runs: TextRun[] = [];
  for (const item of content.items as TextItem[]) {
    if (!("str" in item) || !item.str) continue;
    const [a, b, c, d, e, f] = item.transform as number[];
    const [x, y] = viewport.convertToViewportPoint(e!, f!) as [number, number];
    const size = Math.hypot(c!, d!) || Math.hypot(a!, b!) || 10;
    const fontName = item.fontName ?? "";
    const family = styles[fontName]?.fontFamily ?? "";
    const id = `${fontName} ${family}`.toLowerCase();
    runs.push({
      text: item.str,
      x,
      y,
      w: item.width,
      size,
      font: family,
      bold: /bold|black|heavy|semibold|demi/.test(id),
      italic: /italic|oblique/.test(id),
    });
  }
  return { width: viewport.width, height: viewport.height, runs };
}

export async function allText(doc: PDFDocumentProxy, pages: number[]): Promise<PageText[]> {
  const out: PageText[] = [];
  for (const i of pages) {
    const page = await doc.getPage(i + 1);
    out.push(await pageText(page));
    page.cleanup();
  }
  return out;
}
