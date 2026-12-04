import type { PageText, TextRun } from "../pdf/pdfjs";

/*
 * Reading-order reconstruction from positioned text runs: lines,
 * paragraphs, headings, lists and simple tables. Used by the PDF → Word,
 * Markdown, Text and Excel converters and by the AI tools.
 */

export interface Line {
  text: string;
  x: number;
  y: number;
  right: number;
  size: number;
  bold: boolean;
  italic: boolean;
  runs: TextRun[];
}

export type Structured =
  | { kind: "heading"; level: 1 | 2 | 3; text: string }
  | { kind: "para"; text: string; bold?: boolean }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "pagebreak"; page: number };

/** Groups runs into lines (same baseline), left to right, inserting spaces at gaps. */
export function linesOf(page: PageText): Line[] {
  const runs = [...page.runs].filter((r) => r.text.trim() || r.text === " ").sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: Line[] = [];
  for (const r of runs) {
    const tol = Math.max(2, r.size * 0.45);
    const line = lines.find((l) => Math.abs(l.y - r.y) < tol && r.x >= l.x - r.size * 30);
    if (line) line.runs.push(r);
    else lines.push({ text: "", x: r.x, y: r.y, right: r.x + r.w, size: r.size, bold: r.bold, italic: r.italic, runs: [r] });
  }
  for (const l of lines) {
    l.runs.sort((a, b) => a.x - b.x);
    let text = "";
    let end = -Infinity;
    for (const r of l.runs) {
      const gap = r.x - end;
      if (text && gap > r.size * 0.18 && !text.endsWith(" ") && !r.text.startsWith(" ")) text += " ";
      text += r.text;
      end = Math.max(end, r.x + r.w);
    }
    const chars = l.runs.reduce((s, r) => s + r.text.length, 0) || 1;
    l.text = text.replace(/\s+/g, " ").trim();
    l.x = l.runs[0]!.x;
    l.right = end;
    l.size = l.runs.reduce((s, r) => s + r.size * r.text.length, 0) / chars;
    l.bold = l.runs.filter((r) => r.bold).reduce((s, r) => s + r.text.length, 0) / chars > 0.6;
    l.italic = l.runs.filter((r) => r.italic).reduce((s, r) => s + r.text.length, 0) / chars > 0.6;
  }
  return lines.filter((l) => l.text).sort((a, b) => a.y - b.y || a.x - b.x);
}

/** Lines repeated at the same place on most pages: running headers, footers, page numbers. */
export function furniture(pages: Line[][]): Set<string> {
  const key = (l: Line) => `${Math.round(l.y / 4)}|${l.text.replace(/\d+/g, "#").toLowerCase()}`;
  const counts = new Map<string, number>();
  if (pages.length < 3) return new Set();
  for (const lines of pages) {
    const seen = new Set<string>();
    for (const l of lines) seen.add(key(l));
    for (const k of seen) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const out = new Set<string>();
  for (const [k, n] of counts) if (n >= Math.max(3, pages.length * 0.5)) out.add(k);
  return out;
}

const BULLET = /^([•◦▪▫‣⁃●○■□–—\-*·])\s+/u;
const ORDERED = /^(\(?\d{1,3}[.)]|\(?[a-z][.)]|[ivx]{1,5}[.)])\s+/i;

function bodySize(pages: Line[][]): number {
  const hist = new Map<number, number>();
  for (const lines of pages) for (const l of lines) hist.set(Math.round(l.size * 2) / 2, (hist.get(Math.round(l.size * 2) / 2) ?? 0) + l.text.length);
  let best = 10;
  let max = 0;
  for (const [s, n] of hist) if (n > max) (max = n), (best = s);
  return best;
}

/** Paragraphs, headings and lists in reading order. */
export function structure(pages: PageText[], { pageBreaks = true } = {}): Structured[] {
  const allLines = pages.map(linesOf);
  const skip = furniture(allLines);
  const key = (l: Line) => `${Math.round(l.y / 4)}|${l.text.replace(/\d+/g, "#").toLowerCase()}`;
  const body = bodySize(allLines);
  const larger = [...new Set(allLines.flat().map((l) => Math.round(l.size)).filter((s) => s >= body * 1.18))].sort((a, b) => b - a);
  const levelOf = (l: Line): 1 | 2 | 3 | 0 => {
    const r = Math.round(l.size);
    if (r >= body * 1.18 && l.text.length < 160) return Math.min(3, larger.indexOf(r) + 1) as 1 | 2 | 3;
    if (l.bold && l.text.length < 90 && !/[.:;,]$/.test(l.text) && l.size >= body * 0.98) return 3;
    return 0;
  };

  const out: Structured[] = [];
  allLines.forEach((lines, pi) => {
    if (pi > 0 && pageBreaks) out.push({ kind: "pagebreak", page: pi + 1 });
    let para: { text: string; last: Line; bold: boolean } | null = null;
    let list: Extract<Structured, { kind: "list" }> | null = null;
    const flush = () => {
      if (para) out.push({ kind: "para", text: para.text, ...(para.bold ? { bold: true } : {}) });
      para = null;
    };
    const flushList = () => {
      if (list) out.push(list);
      list = null;
    };
    // The commonest baseline gap between body lines is the line pitch;
    // anything noticeably larger separates paragraphs.
    const pitch = linePitch(lines);
    for (const l of lines) {
      if (skip.has(key(l))) continue;
      const level = levelOf(l);
      if (level) {
        flush();
        flushList();
        const prev = out.at(-1);
        // Multi-line headings: same level directly following.
        if (prev?.kind === "heading" && prev.level === level && prev.text.length < 120) prev.text += ` ${l.text}`;
        else out.push({ kind: "heading", level, text: l.text });
        continue;
      }
      const bullet = BULLET.exec(l.text);
      const ordered = !bullet && ORDERED.exec(l.text);
      if (bullet || ordered) {
        flush();
        const isOrdered = Boolean(ordered);
        if (!list || list.ordered !== isOrdered) {
          flushList();
          list = { kind: "list", ordered: isOrdered, items: [] };
        }
        list.items.push(l.text.slice((bullet || (ordered as RegExpExecArray))[0].length));
        para = null;
        continue;
      }
      // Continuation of a list item: indented line right after it.
      if (list && !para) {
        const lastItem = list.items.length - 1;
        if (lastItem >= 0 && l.x > (lines[0]?.x ?? 0) + 4) {
          list.items[lastItem] = join(list.items[lastItem]!, l.text);
          continue;
        }
        flushList();
      }
      if (para) {
        const gap = l.y - para.last.y;
        const lineHeight = para.last.size * 1.25;
        const sameStyle = Math.abs(l.size - para.last.size) < 1;
        const indented = l.x - para.last.x > l.size * 1.5;
        const prevShort = para.last.right < (lines.reduce((m, x) => Math.max(m, x.right), 0) * 0.7) && /[.!?:"”)]$/.test(para.last.text);
        const limit = pitch ? pitch * 1.12 + 0.5 : lineHeight * 1.6;
        if (gap > 0 && gap < limit && sameStyle && !indented && !prevShort) {
          para.text = join(para.text, l.text);
          para.last = l;
          para.bold &&= l.bold;
          continue;
        }
        flush();
      }
      para = { text: l.text, last: l, bold: l.bold };
    }
    flush();
    flushList();
  });
  return out;
}

function linePitch(lines: Line[]): number {
  const counts = new Map<number, number>();
  for (let i = 1; i < lines.length; i++) {
    const a = lines[i - 1]!;
    const b = lines[i]!;
    if (Math.abs(a.size - b.size) > 0.5) continue;
    const g = Math.round(b.y - a.y);
    if (g > 0 && g < a.size * 3) counts.set(g, (counts.get(g) ?? 0) + 1);
  }
  let best = 0;
  let max = 0;
  for (const [g, n] of counts) if (n > max || (n === max && g < best)) (max = n), (best = g);
  return max >= 2 ? best : 0;
}

/** Joins wrapped lines, undoing end-of-line hyphenation. */
export function join(a: string, b: string): string {
  if (/[a-z]-$/i.test(a) && /^[a-z]/.test(b)) return a.slice(0, -1) + b;
  if (/[　-鿿가-힯]$/.test(a)) return a + b;
  return `${a} ${b}`;
}

/** Plain text of a page in reading order, line by line. */
export function pagePlainText(page: PageText): string {
  return linesOf(page)
    .map((l) => l.text)
    .join("\n");
}

/* --------------------------------------------------------------- tables */

/**
 * Turns each page into rows of cells: runs separated by wide gaps become
 * cells, and cell positions are aligned to shared column boundaries.
 */
export function tableRows(page: PageText): string[][] {
  const lines = linesOf(page);
  type Cell = { x: number; text: string };
  const rows: Cell[][] = lines.map((l) => {
    const cells: Cell[] = [];
    let cur: Cell | null = null;
    let end = -Infinity;
    for (const r of l.runs) {
      if (!r.text.trim()) {
        end = Math.max(end, r.x + r.w);
        continue;
      }
      const gap = r.x - end;
      if (!cur || gap > Math.max(r.size * 1.2, 8)) {
        cur = { x: r.x, text: r.text.trim() };
        cells.push(cur);
      } else cur.text += (gap > r.size * 0.18 ? " " : "") + r.text.trim();
      end = r.x + r.w;
    }
    return cells;
  });
  // Column anchors: cluster cell starts.
  const xs = rows.flat().map((c) => c.x).sort((a, b) => a - b);
  const anchors: number[] = [];
  for (const x of xs) {
    if (!anchors.length || x - anchors.at(-1)! > 12) anchors.push(x);
  }
  return rows.map((cells) => {
    const out: string[] = Array(anchors.length).fill("");
    for (const c of cells) {
      let best = 0;
      for (let i = 0; i < anchors.length; i++) if (anchors[i]! <= c.x + 6) best = i;
      out[best] = out[best] ? `${out[best]} ${c.text}` : c.text;
    }
    return out;
  });
}
