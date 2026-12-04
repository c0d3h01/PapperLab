import { type PDFDocument, type PDFFont, type PDFImage, type PDFPage, rgb } from "@cantoo/pdf-lib";
import { type Family, FontBook } from "../fonts";

/*
 * A small flow typesetter on top of pdf-lib. It knows paragraphs with
 * styled runs, headings, lists, tables, images, rules and page breaks, and
 * paginates them onto real PDF pages with selectable text.
 */

export type RGB = [number, number, number];

export interface Span {
  text: string;
  bold?: boolean;
  italic?: boolean;
  size?: number;
  color?: RGB;
  family?: Family;
  underline?: boolean;
  strike?: boolean;
  /** Background highlight. */
  highlight?: RGB;
}

export interface Paragraph {
  kind: "para";
  spans: Span[];
  align?: "left" | "center" | "right" | "justify";
  /** Base size when spans do not set one. */
  size?: number;
  lineHeight?: number;
  spaceBefore?: number;
  spaceAfter?: number;
  indent?: number;
  firstLineIndent?: number;
  /** List marker drawn in the indent, e.g. "•" or "3.". */
  marker?: string;
  keepWithNext?: boolean;
  shading?: RGB;
}

export interface TableCell {
  paragraphs: Paragraph[];
  colspan?: number;
  shading?: RGB;
}

export interface Table {
  kind: "table";
  rows: TableCell[][];
  /** Relative column widths. */
  columns?: number[];
  headerRows?: number;
  borders?: boolean;
  padding?: number;
  spaceAfter?: number;
}

export interface ImageBlock {
  kind: "image";
  bytes: Uint8Array;
  format: "png" | "jpg";
  width?: number;
  height?: number;
  align?: "left" | "center" | "right";
  spaceAfter?: number;
}

export type Block = Paragraph | Table | ImageBlock | { kind: "pagebreak" } | { kind: "rule"; spaceAfter?: number };

export interface FlowOptions {
  size: [number, number];
  margin?: { top: number; right: number; bottom: number; left: number } | number;
  /** Draws on each page after it is created (headers, footers). */
  decorate?: (page: PDFPage, index: number) => void | Promise<void>;
}

interface Word {
  text: string;
  font: PDFFont;
  size: number;
  width: number;
  space: number;
  span: Span;
  /** True if a line may break after this word. */
  breakAfter: boolean;
}

interface Line {
  words: Word[];
  width: number;
  ascent: number;
  height: number;
}

const BLACK: RGB = [0.08, 0.09, 0.11];

export class Flow {
  readonly fonts: FontBook;
  page!: PDFPage;
  pages: PDFPage[] = [];
  y = 0;
  private readonly margin: { top: number; right: number; bottom: number; left: number };
  private images = new WeakMap<Uint8Array, PDFImage>();

  constructor(
    readonly doc: PDFDocument,
    private readonly opts: FlowOptions,
    fonts?: FontBook,
  ) {
    this.fonts = fonts ?? new FontBook(doc);
    const m = opts.margin ?? 56;
    this.margin = typeof m === "number" ? { top: m, right: m, bottom: m, left: m } : m;
  }

  get contentWidth() {
    return this.opts.size[0] - this.margin.left - this.margin.right;
  }

  private get bottom() {
    return this.margin.bottom;
  }

  async newPage() {
    this.page = this.doc.addPage(this.opts.size);
    this.pages.push(this.page);
    this.y = this.opts.size[1] - this.margin.top;
    await this.opts.decorate?.(this.page, this.pages.length - 1);
  }

  private async ensure(height: number) {
    if (!this.pages.length) await this.newPage();
    if (this.y - height < this.bottom && this.y < this.opts.size[1] - this.margin.top - 0.5) await this.newPage();
  }

  async add(block: Block) {
    if (!this.pages.length) await this.newPage();
    switch (block.kind) {
      case "pagebreak":
        await this.newPage();
        return;
      case "rule":
        await this.ensure(12);
        this.page.drawLine({
          start: { x: this.margin.left, y: this.y - 6 },
          end: { x: this.margin.left + this.contentWidth, y: this.y - 6 },
          thickness: 0.6,
          color: rgb(0.6, 0.63, 0.62),
        });
        this.y -= 12 + (block.spaceAfter ?? 6);
        return;
      case "para":
        await this.paragraph(block, this.margin.left, this.contentWidth);
        return;
      case "table":
        await this.table(block);
        return;
      case "image":
        await this.image(block);
        return;
    }
  }

  async addAll(blocks: Block[]) {
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i]!;
      // Keep headings with the first lines of what follows.
      if (b.kind === "para" && b.keepWithNext) {
        const lines = await this.layoutParagraph(b, this.contentWidth - (b.indent ?? 0));
        const h = lines.reduce((s, l) => s + l.height, 0) + (b.spaceBefore ?? 0) + 3 * (b.size ?? 11) * 1.4;
        await this.ensure(h);
      }
      await this.add(b);
    }
  }

  /* ---------------------------------------------------------- paragraphs */

  async layoutParagraph(p: Paragraph, width: number): Promise<Line[]> {
    const words: Word[] = [];
    for (const span of p.spans) {
      const size = span.size ?? p.size ?? 11;
      // Split into words while keeping spaces as trailing width; CJK breaks anywhere.
      const pieces = span.text.replace(/\r/g, "").split(/(\n|[ \t]+|(?<=[　-鿿가-힯＀-￯]))/u);
      for (const piece of pieces) {
        if (!piece) continue;
        if (piece === "\n") {
          words.push({ text: "\n", font: await this.fonts.std(), size, width: 0, space: 0, span, breakAfter: true });
          continue;
        }
        if (/^[ \t]+$/.test(piece)) {
          const last = words[words.length - 1];
          if (last && last.text !== "\n") {
            last.space += last.font.widthOfTextAtSize(" ", last.size) * piece.length;
            last.breakAfter = true;
          }
          continue;
        }
        const segs = await this.fonts.segments(piece, span.family ?? "sans", span.bold, span.italic);
        segs.forEach((seg, i) => {
          words.push({
            text: seg.text,
            font: seg.font,
            size,
            width: safeWidth(seg.font, seg.text, size),
            space: 0,
            span,
            breakAfter: i === segs.length - 1 && /[　-鿿가-힯＀-￯]$/u.test(seg.text),
          });
        });
      }
    }

    const lines: Line[] = [];
    const first = p.firstLineIndent ?? 0;
    let line: Word[] = [];
    let lineWidth = 0;
    const lh = p.lineHeight ?? 1.35;
    const push = () => {
      // Trailing space on the last word does not count toward the width.
      const w = line.reduce((s, wd, i) => s + wd.width + (i < line.length - 1 ? wd.space : 0), 0);
      const maxSize = Math.max(p.size ?? 11, ...line.map((x) => x.size));
      lines.push({ words: line, width: w, ascent: maxSize * 0.8, height: maxSize * lh });
      line = [];
      lineWidth = 0;
    };
    for (const w of words) {
      if (w.text === "\n") {
        push();
        continue;
      }
      const avail = width - (lines.length === 0 ? first : 0);
      const prev = line[line.length - 1];
      const canBreak = !prev || prev.breakAfter || prev.space > 0;
      if (line.length && canBreak && lineWidth + w.width > avail) push();
      // A single word wider than the line: split it by characters.
      if (!line.length && w.width > avail) {
        for (const part of splitToFit(w, avail)) {
          line.push(part);
          lineWidth += part.width;
          push();
        }
        const last = lines.pop()!;
        line = last.words;
        lineWidth = last.width + (line[line.length - 1]?.space ?? 0);
        continue;
      }
      line.push(w);
      lineWidth += w.width + w.space;
    }
    if (line.length || !lines.length) push();
    return lines;
  }

  async paragraph(p: Paragraph, x: number, width: number, opts: { draw?: boolean; page?: PDFPage; top?: number } = {}): Promise<number> {
    const indent = p.indent ?? 0;
    const lines = await this.layoutParagraph(p, width - indent);
    const inCell = opts.top !== undefined;
    let y = inCell ? opts.top! : this.y;
    if (!inCell) {
      if (this.y < this.opts.size[1] - this.margin.top - 0.5) y -= p.spaceBefore ?? 0;
      this.y = y;
    } else y -= p.spaceBefore ?? 0;
    const startY = y;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      if (!inCell) {
        // Avoid a single orphan line at the bottom of a page.
        const need = line.height + (i === 0 && lines.length > 1 ? lines[1]!.height : 0);
        if (this.y - need < this.bottom) {
          await this.newPage();
          y = this.y;
        }
      }
      const page = opts.page ?? this.page;
      const lineX = x + indent + (i === 0 ? (p.firstLineIndent ?? 0) : 0);
      const avail = width - indent - (i === 0 ? (p.firstLineIndent ?? 0) : 0);
      const baseline = y - line.ascent - (line.height - line.ascent * 1.25) / 2;
      if (opts.draw !== false) {
        if (p.shading) {
          page.drawRectangle({ x: x - 4, y: y - line.height, width: width + 8, height: line.height, color: rgb(...p.shading) });
        }
        if (i === 0 && p.marker) {
          const markerSize = p.size ?? line.words[0]?.size ?? 11;
          const segs = await this.fonts.segments(p.marker, "sans");
          let mx = x + indent - 4 - segs.reduce((s, g) => s + safeWidth(g.font, g.text, markerSize), 0);
          for (const g of segs) {
            page.drawText(g.text, { x: mx, y: baseline, size: markerSize, font: g.font, color: rgb(...BLACK) });
            mx += safeWidth(g.font, g.text, markerSize);
          }
        }
        drawLine(page, line, lineX, baseline, avail, p.align ?? "left", i === lines.length - 1);
      }
      y -= line.height;
      if (!inCell) this.y = y;
    }
    y -= p.spaceAfter ?? 0;
    if (!inCell) this.y = y;
    return startY - y;
  }

  /* -------------------------------------------------------------- tables */

  private async table(t: Table) {
    const pad = t.padding ?? 4;
    const nCols = Math.max(1, ...t.rows.map((r) => r.reduce((s, c) => s + (c.colspan ?? 1), 0)));
    const rel = t.columns && t.columns.length === nCols ? t.columns : Array(nCols).fill(1);
    const total = rel.reduce((a, b) => a + b, 0) || 1;
    const widths = rel.map((w) => (w / total) * this.contentWidth);
    const headerRows = t.headerRows ?? 0;

    const measure = async (row: TableCell[]) => {
      let col = 0;
      let h = 0;
      const cells: { x: number; w: number; cell: TableCell }[] = [];
      for (const cell of row) {
        const span = cell.colspan ?? 1;
        const x = this.margin.left + widths.slice(0, col).reduce((a, b) => a + b, 0);
        const w = widths.slice(col, col + span).reduce((a, b) => a + b, 0);
        let ch = pad * 2;
        for (const p of cell.paragraphs) {
          const lines = await this.layoutParagraph(p, w - pad * 2 - (p.indent ?? 0));
          ch += lines.reduce((s, l) => s + l.height, 0) + (p.spaceBefore ?? 0) + (p.spaceAfter ?? 0);
        }
        h = Math.max(h, ch);
        cells.push({ x, w, cell });
        col += span;
      }
      return { h, cells };
    };

    const drawRow = async (row: TableCell[]) => {
      const { h, cells } = await measure(row);
      await this.ensure(Math.min(h, this.opts.size[1] - this.margin.top - this.margin.bottom));
      for (const { x, w, cell } of cells) {
        if (cell.shading) this.page.drawRectangle({ x, y: this.y - h, width: w, height: h, color: rgb(...cell.shading) });
        if (t.borders !== false) {
          this.page.drawRectangle({ x, y: this.y - h, width: w, height: h, borderColor: rgb(0.62, 0.65, 0.64), borderWidth: 0.5 });
        }
        let top = this.y - pad;
        for (const p of cell.paragraphs) top -= await this.paragraph(p, x + pad, w - pad * 2, { page: this.page, top });
      }
      this.y -= h;
    };

    for (let r = 0; r < t.rows.length; r++) {
      const row = t.rows[r]!;
      const { h } = await measure(row);
      const startPage = this.pages.length;
      if (this.y - h < this.bottom) {
        await this.newPage();
        // Repeat header rows on each new page of the table.
        if (r >= headerRows) for (let k = 0; k < headerRows; k++) await drawRow(t.rows[k]!);
      }
      void startPage;
      await drawRow(row);
    }
    this.y -= t.spaceAfter ?? 10;
  }

  /* -------------------------------------------------------------- images */

  private async image(b: ImageBlock) {
    let img = this.images.get(b.bytes);
    if (!img) {
      img = b.format === "png" ? await this.doc.embedPng(b.bytes) : await this.doc.embedJpg(b.bytes);
      this.images.set(b.bytes, img);
    }
    const maxH = this.opts.size[1] - this.margin.top - this.margin.bottom;
    let w = b.width ?? img.width * 0.75;
    let h = b.height ?? (w / img.width) * img.height;
    const scale = Math.min(1, this.contentWidth / w, maxH / h);
    w *= scale;
    h *= scale;
    await this.ensure(h);
    const x =
      b.align === "center"
        ? this.margin.left + (this.contentWidth - w) / 2
        : b.align === "right"
          ? this.margin.left + this.contentWidth - w
          : this.margin.left;
    this.page.drawImage(img, { x, y: this.y - h, width: w, height: h });
    this.y -= h + (b.spaceAfter ?? 8);
  }
}

function safeWidth(font: PDFFont, text: string, size: number): number {
  try {
    return font.widthOfTextAtSize(text, size);
  } catch {
    return text.length * size * 0.5;
  }
}

function splitToFit(w: Word, avail: number): Word[] {
  const out: Word[] = [];
  let cur = "";
  for (const ch of w.text) {
    const next = cur + ch;
    if (cur && safeWidth(w.font, next, w.size) > avail) {
      out.push({ ...w, text: cur, width: safeWidth(w.font, cur, w.size), space: 0, breakAfter: true });
      cur = ch;
    } else cur = next;
  }
  out.push({ ...w, text: cur, width: safeWidth(w.font, cur, w.size) });
  return out;
}

function drawLine(page: PDFPage, line: Line, x: number, baseline: number, avail: number, align: Paragraph["align"], last: boolean) {
  const gaps = line.words.slice(0, -1).filter((w) => w.space > 0).length;
  let extra = 0;
  if (align === "center") x += (avail - line.width) / 2;
  else if (align === "right") x += avail - line.width;
  else if (align === "justify" && !last && gaps > 0) extra = Math.max(0, (avail - line.width) / gaps);
  let cx = x;
  line.words.forEach((w, i) => {
    const color = rgb(...(w.span.color ?? BLACK));
    if (w.span.highlight) {
      page.drawRectangle({ x: cx, y: baseline - w.size * 0.22, width: w.width, height: w.size * 1.05, color: rgb(...w.span.highlight) });
    }
    try {
      page.drawText(w.text, { x: cx, y: baseline, size: w.size, font: w.font, color });
    } catch {
      // A glyph the font cannot encode: draw what can be drawn.
      const safe = [...w.text].filter((c) => {
        try {
          w.font.encodeText(c);
          return true;
        } catch {
          return false;
        }
      });
      if (safe.length) page.drawText(safe.join(""), { x: cx, y: baseline, size: w.size, font: w.font, color });
    }
    if (w.span.underline) page.drawLine({ start: { x: cx, y: baseline - w.size * 0.12 }, end: { x: cx + w.width, y: baseline - w.size * 0.12 }, thickness: w.size / 18, color });
    if (w.span.strike) page.drawLine({ start: { x: cx, y: baseline + w.size * 0.3 }, end: { x: cx + w.width, y: baseline + w.size * 0.3 }, thickness: w.size / 18, color });
    cx += w.width + (i < line.words.length - 1 ? w.space + (w.space > 0 ? extra : 0) : 0);
  });
}

/** Convenience: a plain paragraph from text. */
export function para(text: string, opts: Omit<Paragraph, "kind" | "spans"> & Partial<Span> = {}): Paragraph {
  const { bold, italic, color, family, underline, strike, ...rest } = opts;
  return { kind: "para", spans: [{ text, bold, italic, color, family, underline, strike, size: opts.size }], ...rest };
}

export function heading(text: string, level: 1 | 2 | 3 = 1): Paragraph {
  const size = [0, 22, 16, 13][level]!;
  return { kind: "para", spans: [{ text, bold: true, size }], size, spaceBefore: level === 1 ? 6 : 12, spaceAfter: 6, keepWithNext: true, lineHeight: 1.2 };
}

/** Turns simple text (paragraphs separated by blank lines, "- " bullets) into blocks. */
export function textBlocks(text: string, size = 11): Block[] {
  const blocks: Block[] = [];
  for (const chunk of text.replace(/\r/g, "").split(/\n{2,}/)) {
    const lines = chunk.split("\n").filter((l) => l.trim());
    if (lines.length && lines.every((l) => /^\s*([-*•]|\d+[.)])\s+/.test(l))) {
      for (const l of lines) {
        const m = /^\s*([-*•]|\d+[.)])\s+(.*)$/.exec(l)!;
        blocks.push(para(m[2]!, { size, indent: 16, marker: /\d/.test(m[1]!) ? m[1]! : "•", spaceAfter: 3 }));
      }
      blocks.push(para("", { size: 4 }));
    } else if (lines.length) {
      blocks.push(para(lines.join(" "), { size, spaceAfter: 8, lineHeight: 1.45 }));
    }
  }
  return blocks;
}
