import type { Block, Paragraph, RGB, Span, Table, TableCell } from "../layout/flow";
import { attr, child, children, descendants, text, type XNode } from "../util/xml";
import { EMU_PER_PT, OoxmlPackage, TWIP_PER_PT, hex, mediaFormat, root } from "./package";

/*
 * DOCX reader: turns WordprocessingML into Flow blocks. It understands
 * styles (with inheritance), headings, numbering, runs, tabs, breaks,
 * hyperlinks, inline pictures, tables with spans and shading, and section
 * page size and margins. Floating shapes and text boxes are flattened into
 * the text flow.
 */

export interface DocxDocument {
  blocks: Block[];
  page?: { width: number; height: number; margin: { top: number; right: number; bottom: number; left: number } };
  title?: string;
  /** Images that could not be placed (formats other than PNG/JPEG). */
  skippedImages: number;
}

interface RunStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  size?: number;
  color?: RGB;
  highlight?: RGB;
  family?: Span["family"];
  caps?: boolean;
}

interface ParaStyle {
  align?: Paragraph["align"];
  spaceBefore?: number;
  spaceAfter?: number;
  indent?: number;
  firstLineIndent?: number;
  lineHeight?: number;
  heading?: number;
  numId?: string;
  ilvl?: number;
  keepWithNext?: boolean;
  pageBreakBefore?: boolean;
  shading?: RGB;
}

interface Style {
  basedOn?: string;
  run: RunStyle;
  para: ParaStyle;
}

const HIGHLIGHT: Record<string, RGB> = {
  yellow: [1, 1, 0],
  green: [0, 1, 0],
  cyan: [0, 1, 1],
  magenta: [1, 0, 1],
  blue: [0, 0, 1],
  red: [1, 0, 0],
  lightGray: [0.83, 0.83, 0.83],
  darkGray: [0.5, 0.5, 0.5],
};

const onOff = (n: XNode | undefined) => (n ? !["0", "false", "off"].includes(attr(n, "val") ?? "") : undefined);
const num = (v: string | undefined) => (v === undefined || v === "" ? undefined : Number(v));
const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

function familyOf(fonts: XNode | undefined): Span["family"] | undefined {
  const name = (attr(fonts, "ascii") ?? attr(fonts, "hAnsi") ?? "").toLowerCase();
  if (!name) return undefined;
  if (/mono|courier|consol|menlo|code/.test(name)) return "mono";
  if (/times|georgia|garamond|cambria|serif|book|palatino/.test(name) && !/sans/.test(name)) return "serif";
  return "sans";
}

function readRunProps(rPr: XNode | undefined): RunStyle {
  if (!rPr) return {};
  const sz = num(attr(child(rPr, "sz"), "val"));
  const u = attr(child(rPr, "u"), "val");
  const hl = attr(child(rPr, "highlight"), "val");
  const shd = attr(child(rPr, "shd"), "fill");
  return clean({
    bold: onOff(child(rPr, "b")),
    italic: onOff(child(rPr, "i")),
    underline: child(rPr, "u") ? u !== "none" : undefined,
    strike: onOff(child(rPr, "strike")) ?? onOff(child(rPr, "dstrike")),
    size: sz ? sz / 2 : undefined,
    color: hex(attr(child(rPr, "color"), "val")),
    highlight: (hl && HIGHLIGHT[hl]) || hex(shd),
    family: familyOf(child(rPr, "rFonts")),
    caps: onOff(child(rPr, "caps")),
  });
}

function readParaProps(pPr: XNode | undefined): ParaStyle {
  if (!pPr) return {};
  const jc = attr(child(pPr, "jc"), "val");
  const spacing = child(pPr, "spacing");
  const ind = child(pPr, "ind");
  const numPr = child(pPr, "numPr");
  const line = num(attr(spacing, "line"));
  const lineRule = attr(spacing, "lineRule");
  const outline = num(attr(child(pPr, "outlineLvl"), "val"));
  const hanging = num(attr(ind, "hanging"));
  const first = num(attr(ind, "firstLine"));
  return clean({
    align: jc === "center" ? "center" : jc === "right" || jc === "end" ? "right" : jc === "both" || jc === "distribute" ? "justify" : jc ? "left" : undefined,
    spaceBefore: num(attr(spacing, "before")) !== undefined ? num(attr(spacing, "before"))! / TWIP_PER_PT : undefined,
    spaceAfter: num(attr(spacing, "after")) !== undefined ? num(attr(spacing, "after"))! / TWIP_PER_PT : undefined,
    lineHeight: line && (!lineRule || lineRule === "auto") ? Math.max(1, (line / 240) * 1.15) : undefined,
    indent: num(attr(ind, "left") ?? attr(ind, "start")) !== undefined ? num(attr(ind, "left") ?? attr(ind, "start"))! / TWIP_PER_PT : undefined,
    firstLineIndent: hanging !== undefined ? -hanging / TWIP_PER_PT : first !== undefined ? first / TWIP_PER_PT : undefined,
    heading: outline !== undefined && outline < 9 ? outline + 1 : undefined,
    numId: attr(child(numPr, "numId"), "val"),
    ilvl: num(attr(child(numPr, "ilvl"), "val")),
    keepWithNext: onOff(child(pPr, "keepNext")),
    pageBreakBefore: onOff(child(pPr, "pageBreakBefore")),
    shading: hex(attr(child(pPr, "shd"), "fill")),
  });
}

interface Level {
  format: string;
  text: string;
  start: number;
  indent?: number;
}

function roman(n: number) {
  const map: [number, string][] = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
  let out = "";
  for (const [v, s] of map) while (n >= v) (out += s), (n -= v);
  return out;
}

function formatNumber(n: number, format: string): string {
  switch (format) {
    case "lowerLetter":
      return String.fromCharCode(96 + (((n - 1) % 26) + 1));
    case "upperLetter":
      return String.fromCharCode(64 + (((n - 1) % 26) + 1));
    case "lowerRoman":
      return roman(n);
    case "upperRoman":
      return roman(n).toUpperCase();
    default:
      return String(n);
  }
}

class Numbering {
  private readonly levels = new Map<string, Level[]>();
  private readonly counters = new Map<string, number[]>();

  constructor(doc: XNode | undefined) {
    const abstract = new Map<string, Level[]>();
    for (const a of children(doc, "abstractNum")) {
      const lvls: Level[] = [];
      for (const l of children(a, "lvl")) {
        const i = Number(attr(l, "ilvl") ?? 0);
        lvls[i] = {
          format: attr(child(l, "numFmt"), "val") ?? "decimal",
          text: attr(child(l, "lvlText"), "val") ?? "%1.",
          start: Number(attr(child(l, "start"), "val") ?? 1),
          indent: num(attr(child(child(l, "pPr"), "ind"), "left")),
        };
      }
      abstract.set(attr(a, "abstractNumId") ?? "", lvls);
    }
    for (const n of children(doc, "num")) {
      const id = attr(n, "numId");
      const abs = attr(child(n, "abstractNumId"), "val");
      if (id && abs && abstract.has(abs)) this.levels.set(id, abstract.get(abs)!);
    }
  }

  marker(numId: string, ilvl: number): { marker: string; indent: number } | null {
    const lvls = this.levels.get(numId);
    const lvl = lvls?.[ilvl];
    if (!lvls || !lvl || lvl.format === "none") return null;
    const counts = this.counters.get(numId) ?? [];
    counts[ilvl] = (counts[ilvl] ?? lvl.start - 1) + 1;
    counts.length = ilvl + 1; // restart deeper levels
    this.counters.set(numId, counts);
    const indent = lvl.indent !== undefined ? lvl.indent / TWIP_PER_PT : 18 * (ilvl + 1);
    if (lvl.format === "bullet") {
      const glyph = lvl.text;
      // Symbol-font bullets come through as private-use characters.
      const safe = !glyph || /[-]/.test(glyph) ? ["•", "◦", "▪"][ilvl % 3]! : glyph;
      return { marker: safe, indent };
    }
    const marker = lvl.text.replace(/%(\d)/g, (_, d: string) => {
      const k = Number(d) - 1;
      return formatNumber(counts[k] ?? lvls[k]?.start ?? 1, lvls[k]?.format ?? "decimal");
    });
    return { marker, indent };
  }
}

export function readDocx(bytes: Uint8Array): DocxDocument {
  const pkg = new OoxmlPackage(bytes, "Word");
  const mainPath = [...pkg.rels("").values()].find((r) => r.type === "officeDocument")?.target ?? "word/document.xml";
  const document = root(pkg.xml(mainPath));
  const body = child(document, "body");
  if (!body) throw new Error("The document has no body.");
  const rels = pkg.rels(mainPath);
  const relOf = (type: string) => [...rels.values()].find((r) => r.type === type)?.target;

  // Styles with basedOn inheritance.
  const styles = new Map<string, Style>();
  const stylesDoc = root(pkg.xml(relOf("styles") ?? "word/styles.xml"));
  const defaults = child(stylesDoc, "docDefaults");
  const baseRun = readRunProps(child(child(defaults, "rPrDefault"), "rPr"));
  const basePara = readParaProps(child(child(defaults, "pPrDefault"), "pPr"));
  let defaultParaStyle = "Normal";
  for (const s of children(stylesDoc, "style")) {
    const id = attr(s, "styleId");
    if (!id) continue;
    if (attr(s, "type") === "paragraph" && attr(s, "default") === "1") defaultParaStyle = id;
    const name = (attr(child(s, "name"), "val") ?? id).toLowerCase();
    const para = readParaProps(child(s, "pPr"));
    const h = /^heading (\d)$/.exec(name);
    if (h) para.heading = Number(h[1]);
    else if (name === "title") para.heading = 0;
    styles.set(id, { basedOn: attr(child(s, "basedOn"), "val"), run: readRunProps(child(s, "rPr")), para });
  }
  const resolved = new Map<string, Style>();
  const resolve = (id: string | undefined, depth = 0): Style => {
    if (!id || depth > 12) return { run: {}, para: {} };
    const cached = resolved.get(id);
    if (cached) return cached;
    const s = styles.get(id);
    if (!s) return { run: {}, para: {} };
    const parent = resolve(s.basedOn, depth + 1);
    const out = { run: { ...parent.run, ...s.run }, para: { ...parent.para, ...s.para } };
    resolved.set(id, out);
    return out;
  };

  const numbering = new Numbering(root(pkg.xml(relOf("numbering") ?? "word/numbering.xml")));
  let skippedImages = 0;

  // Default sizes for headings when the style does not set one.
  const HEADING_SIZE = [26, 20, 16, 13.5, 12, 11, 11, 11, 11, 11];

  const imageBlock = (drawing: XNode): Block | null => {
    const blip = descendants(drawing, "blip")[0];
    const id = attr(blip, "embed");
    const target = id ? rels.get(id)?.target : undefined;
    const data = target ? pkg.bytes(target) : undefined;
    if (!data) return null;
    const format = mediaFormat(data);
    if (!format) {
      skippedImages++;
      return null;
    }
    const extent = descendants(drawing, "extent")[0];
    const cx = Number(attr(extent, "cx") ?? 0) / EMU_PER_PT;
    const cy = Number(attr(extent, "cy") ?? 0) / EMU_PER_PT;
    return { kind: "image", bytes: data, format, width: cx || undefined, height: cy || undefined, align: "left", spaceAfter: 6 };
  };

  const paragraph = (p: XNode, out: Block[], inCell = false) => {
    const pPr = child(p, "pPr");
    const styleId = attr(child(pPr, "pStyle"), "val") ?? defaultParaStyle;
    const style = resolve(styleId);
    const pStyle: ParaStyle = { ...basePara, ...style.para, ...readParaProps(pPr) };
    const runBase: RunStyle = { ...baseRun, ...style.run };
    if (pStyle.heading !== undefined && runBase.size === undefined) runBase.size = HEADING_SIZE[pStyle.heading];
    if (pStyle.heading !== undefined && runBase.bold === undefined) runBase.bold = true;

    if (pStyle.pageBreakBefore && !inCell) out.push({ kind: "pagebreak" });

    const startLen = out.length;
    let spans: Span[] = [];
    const pending: Block[] = [];
    const flush = (spaceAfter?: number) => {
      if (!spans.length) return;
      out.push(makePara(spans, pStyle, runBase, spaceAfter));
      spans = [];
    };

    const walkRun = (r: XNode, linkColor?: boolean) => {
      const rs: RunStyle = { ...runBase, ...readRunProps(child(r, "rPr")) };
      const rStyle = attr(child(child(r, "rPr"), "rStyle"), "val");
      if (rStyle) Object.assign(rs, resolve(rStyle).run, readRunProps(child(r, "rPr")));
      if (linkColor && !rs.color) Object.assign(rs, { color: [0.12, 0.25, 0.9] as RGB, underline: true });
      for (const c of children(r)) {
        switch (c.name.split(":").pop()) {
          case "t": {
            const t = text(c);
            spans.push(spanOf(rs.caps ? t.toUpperCase() : t, rs));
            break;
          }
          case "tab":
            spans.push(spanOf("    ", rs));
            break;
          case "br":
          case "cr":
            if (attr(c, "type") === "page" && !inCell) {
              flush(0);
              out.push({ kind: "pagebreak" });
            } else spans.push(spanOf("\n", rs));
            break;
          case "noBreakHyphen":
            spans.push(spanOf("‑", rs));
            break;
          case "sym":
            spans.push(spanOf("•", rs));
            break;
          case "drawing":
          case "pict":
          case "object": {
            const img = imageBlock(c);
            if (img) pending.push(img);
            // Text boxes inside drawings: pull their paragraphs into the flow.
            for (const tb of descendants(c, "txbxContent")) for (const inner of children(tb, "p")) paragraph(inner, pending, inCell);
            break;
          }
        }
      }
    };

    const walk = (node: XNode, link = false) => {
      for (const c of children(node)) {
        const n = c.name.split(":").pop();
        if (n === "r") walkRun(c, link);
        else if (n === "hyperlink") walk(c, true);
        else if (n === "smartTag" || n === "ins" || n === "customXml" || n === "fldSimple" || n === "sdt" || n === "sdtContent") walk(c, link);
      }
    };
    walk(p);

    if (pStyle.numId && pStyle.numId !== "0") {
      const m = numbering.marker(pStyle.numId, pStyle.ilvl ?? 0);
      if (m) {
        pStyle.indent = Math.max(pStyle.indent ?? 0, m.indent);
        pStyle.firstLineIndent = 0;
        const para = makePara(spans.length ? spans : [spanOf(" ", runBase)], pStyle, runBase);
        para.marker = m.marker;
        out.push(para, ...pending);
        return;
      }
    }
    // Empty paragraphs keep their vertical space, as in Word.
    if (!spans.length && !pending.length && out.length === startLen) spans.push(spanOf(" ", runBase));
    flush();
    out.push(...pending);
  };

  const table = (tbl: XNode, out: Block[]) => {
    const grid = children(child(tbl, "tblGrid"), "gridCol").map((g) => Number(attr(g, "w") ?? 0) || 1);
    const rows: TableCell[][] = [];
    let headerRows = 0;
    for (const tr of children(tbl, "tr")) {
      const trPr = child(tr, "trPr");
      if (child(trPr, "tblHeader") && rows.length === headerRows) headerRows++;
      const row: TableCell[] = [];
      for (const tc of children(tr, "tc")) {
        const tcPr = child(tc, "tcPr");
        if (attr(child(tcPr, "vMerge"), "val") === undefined && child(tcPr, "vMerge")) {
          // Continuation of a vertical merge: leave the cell empty.
          row.push({ paragraphs: [], colspan: Number(attr(child(tcPr, "gridSpan"), "val") ?? 1) });
          continue;
        }
        const blocks: Block[] = [];
        for (const c of children(tc)) {
          if (c.name.endsWith(":p") || c.name === "p") paragraph(c, blocks, true);
          else if (c.name.endsWith(":tbl")) blocks.push(...flattenTable(c));
        }
        row.push({
          paragraphs: blocks.filter((b): b is Paragraph => b.kind === "para"),
          colspan: Number(attr(child(tcPr, "gridSpan"), "val") ?? 1),
          shading: hex(attr(child(tcPr, "shd"), "fill")),
        });
      }
      rows.push(row);
    }
    const borders = child(child(tbl, "tblPr"), "tblBorders");
    const t: Table = { kind: "table", rows, columns: grid.length ? grid : undefined, headerRows, borders: !borders || !children(borders).every((b) => attr(b, "val") === "nil" || attr(b, "val") === "none"), padding: 4, spaceAfter: 10 };
    out.push(t);
  };

  // Nested tables are rare; render their cells as paragraphs.
  const flattenTable = (tbl: XNode): Block[] => {
    const blocks: Block[] = [];
    for (const p of descendants(tbl, "p")) paragraph(p, blocks, true);
    return blocks;
  };

  const blocks: Block[] = [];
  const walkBody = (node: XNode) => {
    for (const c of children(node)) {
      const n = c.name.split(":").pop();
      if (n === "p") paragraph(c, blocks);
      else if (n === "tbl") table(c, blocks);
      else if (n === "sdt") walkBody(child(c, "sdtContent") ?? c);
      else if (n === "customXml") walkBody(c);
    }
  };
  walkBody(body);

  // Page geometry from the last section.
  const sect = child(body, "sectPr");
  const pgSz = child(sect, "pgSz");
  const pgMar = child(sect, "pgMar");
  let page: DocxDocument["page"];
  if (pgSz) {
    const tw = (v: string | undefined, d: number) => (v ? Number(v) / TWIP_PER_PT : d);
    page = {
      width: tw(attr(pgSz, "w"), 595.28),
      height: tw(attr(pgSz, "h"), 841.89),
      margin: { top: tw(attr(pgMar, "top"), 72), right: tw(attr(pgMar, "right"), 72), bottom: tw(attr(pgMar, "bottom"), 72), left: tw(attr(pgMar, "left"), 72) },
    };
  }
  const core = root(pkg.xml("docProps/core.xml"));
  const title = text(child(core, "title")).trim() || undefined;
  while (blocks.at(-1)?.kind === "pagebreak") blocks.pop();
  return { blocks, page, title, skippedImages };
}

function spanOf(t: string, rs: RunStyle): Span {
  return clean({ text: t, bold: rs.bold, italic: rs.italic, underline: rs.underline, strike: rs.strike, size: rs.size, color: rs.color, highlight: rs.highlight, family: rs.family });
}

function makePara(spans: Span[], ps: ParaStyle, rs: RunStyle, spaceAfter?: number): Paragraph {
  const size = rs.size ?? 11;
  return clean({
    kind: "para" as const,
    spans: mergeSpans(spans),
    size,
    align: ps.align,
    spaceBefore: ps.spaceBefore ?? (ps.heading !== undefined ? size * 0.6 : 0),
    spaceAfter: spaceAfter ?? ps.spaceAfter ?? (ps.heading !== undefined ? 4 : 6),
    indent: ps.indent,
    firstLineIndent: ps.firstLineIndent,
    lineHeight: ps.lineHeight ?? (ps.heading !== undefined ? 1.15 : 1.3),
    keepWithNext: ps.keepWithNext ?? (ps.heading !== undefined ? true : undefined),
    shading: ps.shading,
  });
}

/** Joins adjacent runs with identical styling (Word splits runs constantly). */
function mergeSpans(spans: Span[]): Span[] {
  const out: Span[] = [];
  const key = (s: Span) => JSON.stringify({ ...s, text: "" });
  for (const s of spans) {
    const prev = out.at(-1);
    if (prev && key(prev) === key(s)) prev.text += s.text;
    else out.push({ ...s });
  }
  return out;
}

