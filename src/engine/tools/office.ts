import { PDFDocument, type PDFPage, rgb } from "@cantoo/pdf-lib";
import { ToolError, throwIfAborted } from "../errors";
import { Flow, heading, para, type Block, type Paragraph, type TableCell } from "../layout/flow";
import { readDocx } from "../office/docx";
import { readPptx, type Box, type SlideShape } from "../office/pptx";
import { columnName, readCsv, readXlsx, type Sheet } from "../office/xlsx";
import { savePdf } from "../pdf/open";
import { paperSize } from "../pdf/paper";
import { extOf, file, named, stem } from "../util/files";
import type { ToolRun } from "../types";

/* ----------------------------------------------------------------- Word */

export const wordToPdf: ToolRun = async ([f], options, ctx) => {
  ctx.progress({ label: "Reading document" });
  const docx = readDocx(f!.bytes);
  const doc = await PDFDocument.create();
  const paper = String(options.paper ?? "auto");
  const size: [number, number] = paper === "auto" && docx.page ? [docx.page.width, docx.page.height] : paperSize(paper === "auto" ? "a4" : paper);
  const margin = paper === "auto" && docx.page ? docx.page.margin : 64;
  const flow = new Flow(doc, { size, margin });
  ctx.progress({ label: "Typesetting" });
  await flow.addAll(docx.blocks);
  if (!flow.pages.length) await flow.newPage();
  doc.setTitle(docx.title ?? stem(f!.name));
  return {
    files: [file(named(f!.name, "", "pdf"), await savePdf(doc), "pdf")],
    report: [
      { label: "Pages", value: String(doc.getPageCount()) },
      ...(docx.skippedImages ? [{ label: "Images skipped", value: `${docx.skippedImages} (EMF/WMF or other formats)`, tone: "warn" as const }] : []),
    ],
  };
};

/* ----------------------------------------------------------- PowerPoint */

async function drawShape(flow: Flow, page: PDFPage, H: number, s: SlideShape) {
  const y = (box: Box) => H - box.y - box.h;
  switch (s.kind) {
    case "shape": {
      const common = { color: s.fill ? rgb(...s.fill) : undefined, borderColor: s.line ? rgb(...s.line.color) : undefined, borderWidth: s.line?.width ?? 0 };
      if (s.geometry === "ellipse") page.drawEllipse({ x: s.x + s.w / 2, y: H - s.y - s.h / 2, xScale: s.w / 2, yScale: s.h / 2, ...common });
      else page.drawRectangle({ x: s.x, y: y(s), width: s.w, height: s.h, ...common });
      return;
    }
    case "image": {
      const img = s.format === "png" ? await flow.doc.embedPng(s.bytes) : await flow.doc.embedJpg(s.bytes);
      page.drawImage(img, { x: s.x, y: y(s), width: s.w, height: s.h });
      return;
    }
    case "text": {
      const [t, r, b, l] = s.inset;
      const width = Math.max(10, s.w - l - r);
      let total = 0;
      for (const p of s.paragraphs) total += await flow.paragraph(p, 0, width, { draw: false, page, top: 0 });
      const inner = s.h - t - b;
      let top = H - s.y - t;
      if (s.anchor === "ctr") top -= Math.max(0, (inner - total) / 2);
      else if (s.anchor === "b") top -= Math.max(0, inner - total);
      for (const p of s.paragraphs) top -= await flow.paragraph(p, s.x + l, width, { page, top });
      return;
    }
    case "table": {
      const total = s.columns.reduce((a, c) => a + c, 0) || 1;
      const widths = s.columns.map((c) => (c / total) * s.w);
      let top = H - s.y;
      for (const row of s.rows) {
        let h = 0;
        for (const [i, cell] of row.entries()) {
          let ch = 8;
          for (const p of cell.text) ch += await flow.paragraph(p, 0, (widths[i] ?? 50) - 8, { draw: false, page, top: 0 });
          h = Math.max(h, ch);
        }
        let x = s.x;
        for (const [i, cell] of row.entries()) {
          const w = widths[i] ?? 50;
          page.drawRectangle({ x, y: top - h, width: w, height: h, color: cell.fill ? rgb(...cell.fill) : undefined, borderColor: rgb(0.6, 0.62, 0.62), borderWidth: 0.6 });
          let ty = top - 4;
          for (const p of cell.text) ty -= await flow.paragraph(p, x + 4, w - 8, { page, top: ty });
          x += w;
        }
        top -= h;
      }
      return;
    }
  }
}

export const powerpointToPdf: ToolRun = async ([f], options, ctx) => {
  ctx.progress({ label: "Reading slides" });
  const pres = readPptx(f!.bytes);
  if (!pres.slides.length) throw new ToolError("empty", "This presentation has no visible slides.");
  const doc = await PDFDocument.create();
  const flow = new Flow(doc, { size: [pres.width, pres.height], margin: 48 });
  for (const [i, slide] of pres.slides.entries()) {
    throwIfAborted(ctx.signal);
    ctx.progress({ value: i / pres.slides.length, label: `Slide ${i + 1} of ${pres.slides.length}` });
    const page = doc.addPage([pres.width, pres.height]);
    page.drawRectangle({ x: 0, y: 0, width: pres.width, height: pres.height, color: rgb(...(slide.background ?? [1, 1, 1])) });
    if (slide.backgroundImage) {
      const img = slide.backgroundImage.format === "png" ? await doc.embedPng(slide.backgroundImage.bytes) : await doc.embedJpg(slide.backgroundImage.bytes);
      const scale = Math.max(pres.width / img.width, pres.height / img.height);
      page.drawImage(img, { x: (pres.width - img.width * scale) / 2, y: (pres.height - img.height * scale) / 2, width: img.width * scale, height: img.height * scale });
    }
    for (const shape of slide.shapes) await drawShape(flow, page, pres.height, shape);
    if (options.notes && slide.notes) {
      // A notes page follows its slide, in the flow's own pagination.
      const notes = new Flow(doc, { size: [pres.width, pres.height], margin: 48 });
      await notes.newPage();
      await notes.addAll([para(`Notes · slide ${i + 1}`, { size: 11, bold: true, color: [0.35, 0.38, 0.4], spaceAfter: 10 }), ...notesBlocks(slide.notes)]);
    }
  }
  doc.setTitle(stem(f!.name));
  return {
    files: [file(named(f!.name, "", "pdf"), await savePdf(doc), "pdf")],
    report: [
      { label: "Slides", value: String(pres.slides.length) },
      ...(options.notes ? [{ label: "Notes pages", value: String(pres.slides.filter((s) => s.notes).length) }] : []),
      ...(pres.skippedImages ? [{ label: "Images skipped", value: `${pres.skippedImages} (EMF/WMF/SVG)`, tone: "warn" as const }] : []),
    ],
  };
};

function notesBlocks(text: string): Block[] {
  return text.split(/\n+/).map((line) => para(line, { size: 14, lineHeight: 1.4, spaceAfter: 6 }));
}

/* ---------------------------------------------------------------- Excel */

const CELL_SIZE = 8.5;
const CHAR_W = CELL_SIZE * 0.56;
const MAX_CELLS = 200_000;

/** Splits columns into groups that fit the page width (wide sheets). */
export function columnGroups(widths: number[], available: number): number[][] {
  const groups: number[][] = [];
  let cur: number[] = [];
  let used = 0;
  widths.forEach((w, i) => {
    if (w === 0) return; // hidden column
    const pt = Math.min(available, w * CHAR_W + 8);
    if (cur.length && used + pt > available) {
      groups.push(cur);
      cur = [];
      used = 0;
    }
    cur.push(i);
    used += pt;
  });
  if (cur.length) groups.push(cur);
  return groups;
}

export const excelToPdf: ToolRun = async ([f], options, ctx) => {
  ctx.progress({ label: "Reading workbook" });
  const ext = extOf(f!.name);
  const sheets: Sheet[] =
    ext === "csv" || ext === "tsv" || f!.type.startsWith("text/") ? readCsv(new TextDecoder().decode(f!.bytes), stem(f!.name)) : readXlsx(f!.bytes);
  const nonEmpty = sheets.filter((s) => s.rows.length);
  if (!nonEmpty.length) throw new ToolError("empty", "The workbook has no cells with content.");
  const [w, h] = paperSize(String(options.paper ?? "a4"));
  const landscape = options.landscape !== false;
  const size: [number, number] = landscape ? [Math.max(w, h), Math.min(w, h)] : [Math.min(w, h), Math.max(w, h)];
  const doc = await PDFDocument.create();
  const flow = new Flow(doc, { size, margin: { top: 40, right: 36, bottom: 44, left: 36 } });
  let truncated = false;
  for (const [si, sheet] of nonEmpty.entries()) {
    throwIfAborted(ctx.signal);
    ctx.progress({ value: si / nonEmpty.length, label: `Sheet ${sheet.name}` });
    let rows = sheet.rows;
    const cols = sheet.widths.length || 1;
    if (rows.length * cols > MAX_CELLS) {
      rows = rows.slice(0, Math.floor(MAX_CELLS / cols));
      truncated = true;
    }
    const groups = columnGroups(sheet.widths, flow.contentWidth);
    for (const [gi, group] of groups.entries()) {
      if (si > 0 || gi > 0) await flow.add({ kind: "pagebreak" });
      const title = groups.length > 1 ? `${sheet.name} · columns ${columnName(group[0]!)}–${columnName(group.at(-1)!)}` : sheet.name;
      if (nonEmpty.length > 1 || groups.length > 1) await flow.add({ ...heading(title, 3), spaceBefore: 0 });
      const cell = (text: string, col: number, header: boolean): TableCell => ({
        paragraphs: [
          {
            kind: "para",
            spans: [{ text: text || " ", size: CELL_SIZE, bold: header }],
            size: CELL_SIZE,
            lineHeight: 1.2,
            align: !header && sheet.numeric[col] ? "right" : "left",
          } satisfies Paragraph,
        ],
        shading: header ? [0.93, 0.94, 0.94] : undefined,
      });
      await flow.add({
        kind: "table",
        rows: rows.map((r, ri) => group.map((c) => cell(r[c] ?? "", c, ri === 0))),
        columns: group.map((c) => Math.max(3, sheet.widths[c]!)),
        headerRows: rows.length > 1 ? 1 : 0,
        borders: options.gridlines !== false,
        padding: 3,
      });
    }
  }
  doc.setTitle(stem(f!.name));
  return {
    files: [file(named(f!.name, "", "pdf"), await savePdf(doc), "pdf")],
    report: [
      { label: "Sheets", value: String(nonEmpty.length) },
      { label: "Pages", value: String(doc.getPageCount()) },
      ...(truncated ? [{ label: "Truncated", value: `Sheets were cut at ${MAX_CELLS.toLocaleString()} cells`, tone: "warn" as const }] : []),
    ],
  };
};
