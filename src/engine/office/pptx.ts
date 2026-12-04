import type { Paragraph, RGB, Span } from "../layout/flow";
import { attr, child, children, descendants, text, type XNode } from "../util/xml";
import { EMU_PER_PT, OoxmlPackage, hex, mediaFormat, relId, root } from "./package";

/*
 * PPTX reader: each slide becomes a list of positioned shapes (text boxes,
 * pictures, tables and filled rectangles) in points, top-left origin.
 * Placeholder geometry and text styles are inherited from the slide layout
 * and master; theme colours are resolved through the master's colour map.
 */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type SlideShape =
  | (Box & { kind: "shape"; geometry: "rect" | "ellipse" | "roundRect"; fill?: RGB; line?: { color: RGB; width: number } })
  | (Box & { kind: "text"; paragraphs: Paragraph[]; anchor: "t" | "ctr" | "b"; inset: [number, number, number, number]; fill?: RGB; line?: { color: RGB; width: number } })
  | (Box & { kind: "image"; bytes: Uint8Array; format: "png" | "jpg" })
  | (Box & { kind: "table"; rows: { text: Paragraph[]; fill?: RGB }[][]; columns: number[] });

export interface Slide {
  background?: RGB;
  backgroundImage?: { bytes: Uint8Array; format: "png" | "jpg" };
  shapes: SlideShape[];
  notes: string;
}

export interface Presentation {
  width: number;
  height: number;
  slides: Slide[];
  skippedImages: number;
}

type ColorMap = Record<string, string>;

interface Ctx {
  pkg: OoxmlPackage;
  theme: Record<string, RGB>;
  clrMap: ColorMap;
  skipped: { images: number };
}

function color(node: XNode | undefined, c: Ctx): RGB | undefined {
  if (!node) return undefined;
  const fill = child(node, "solidFill") ?? (node.name.endsWith("solidFill") ? node : undefined);
  const src = fill ?? node;
  const srgb = child(src, "srgbClr");
  let base: RGB | undefined;
  let mod: XNode | undefined;
  if (srgb) {
    base = hex(attr(srgb, "val"));
    mod = srgb;
  }
  const scheme = child(src, "schemeClr");
  if (scheme) {
    const key = attr(scheme, "val") ?? "";
    const mapped = c.clrMap[key] ?? key;
    base = c.theme[mapped] ?? c.theme[key];
    mod = scheme;
  }
  const sys = child(src, "sysClr");
  if (sys) base = hex(attr(sys, "lastClr")) ?? (attr(sys, "val") === "window" ? [1, 1, 1] : [0, 0, 0]);
  const prst = child(src, "prstClr");
  if (prst) base = attr(prst, "val") === "white" ? [1, 1, 1] : [0, 0, 0];
  if (!base || !mod) return base;
  // Luminance modifiers used by theme tints and shades.
  let [r, g, b] = base;
  const lumMod = Number(attr(child(mod, "lumMod"), "val") ?? 100000) / 100000;
  const lumOff = Number(attr(child(mod, "lumOff"), "val") ?? 0) / 100000;
  const tint = attr(child(mod, "tint"), "val");
  const shade = attr(child(mod, "shade"), "val");
  const adj = (v: number) => {
    let x = v * lumMod + lumOff;
    if (tint) x = x + (1 - x) * (1 - Number(tint) / 100000);
    if (shade) x = x * (Number(shade) / 100000);
    return Math.min(1, Math.max(0, x));
  };
  [r, g, b] = [adj(r), adj(g), adj(b)];
  return [r, g, b];
}

function readTheme(doc: XNode | undefined): Record<string, RGB> {
  const out: Record<string, RGB> = {};
  const scheme = descendants(doc, "clrScheme")[0];
  for (const c of children(scheme)) {
    const key = c.name.split(":").pop()!;
    const srgb = child(c, "srgbClr");
    const sys = child(c, "sysClr");
    const v = hex(attr(srgb, "val")) ?? hex(attr(sys, "lastClr"));
    if (v) out[key] = v;
  }
  return out;
}

function xfrmOf(spPr: XNode | undefined): Box | undefined {
  const xfrm = child(spPr, "xfrm");
  const off = child(xfrm, "off");
  const ext = child(xfrm, "ext");
  if (!off || !ext) return undefined;
  return {
    x: Number(attr(off, "x") ?? 0) / EMU_PER_PT,
    y: Number(attr(off, "y") ?? 0) / EMU_PER_PT,
    w: Number(attr(ext, "cx") ?? 0) / EMU_PER_PT,
    h: Number(attr(ext, "cy") ?? 0) / EMU_PER_PT,
  };
}

interface Placeholder {
  type: string;
  idx: string;
}

function placeholderOf(node: XNode): Placeholder | undefined {
  const nv = children(node).find((c) => c.name.startsWith("p:nv"));
  const ph = child(child(nv, "nvPr"), "ph");
  if (!ph) return undefined;
  return { type: attr(ph, "type") ?? "body", idx: attr(ph, "idx") ?? "" };
}

/** Placeholder shapes from a layout or master, for geometry and text style inheritance. */
function placeholders(doc: XNode | undefined) {
  const list: { ph: Placeholder; node: XNode }[] = [];
  for (const sp of descendants(child(child(doc, "cSld"), "spTree"), "sp")) {
    const ph = placeholderOf(sp);
    if (ph) list.push({ ph, node: sp });
  }
  return list;
}

function matchPlaceholder(list: { ph: Placeholder; node: XNode }[], ph: Placeholder) {
  const norm = (t: string) => (t === "ctrTitle" ? "title" : t === "subTitle" ? "body" : t);
  return (
    (ph.idx && list.find((l) => l.ph.idx === ph.idx)) ||
    list.find((l) => l.ph.type === ph.type) ||
    list.find((l) => norm(l.ph.type) === norm(ph.type))
  )?.node;
}

interface TextDefaults {
  size?: number;
  bold?: boolean;
  color?: RGB;
  align?: Paragraph["align"];
  bullet?: string;
}

/** Level-1 defaults from a list style element (lstStyle, titleStyle, bodyStyle). */
function levelDefaults(style: XNode | undefined, level: number, c: Ctx): TextDefaults {
  const lvl = child(style, `lvl${level + 1}pPr`);
  if (!lvl) return {};
  const def = child(lvl, "defRPr");
  const sz = attr(def, "sz");
  const algn = attr(lvl, "algn");
  const bu = child(lvl, "buChar");
  return clean({
    size: sz ? Number(sz) / 100 : undefined,
    bold: attr(def, "b") === "1" ? true : undefined,
    color: color(def, c),
    align: algnOf(algn),
    bullet: child(lvl, "buNone") ? "" : bu ? attr(bu, "char") : undefined,
  });
}

function algnOf(a: string | undefined): Paragraph["align"] | undefined {
  return a === "ctr" ? "center" : a === "r" ? "right" : a === "just" ? "justify" : a === "l" ? "left" : undefined;
}

const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

function familyOf(rPr: XNode | undefined): Span["family"] | undefined {
  const face = (attr(child(rPr, "latin"), "typeface") ?? "").toLowerCase();
  if (!face || face.startsWith("+")) return undefined;
  if (/mono|courier|consol/.test(face)) return "mono";
  if (/times|georgia|garamond|cambria|serif/.test(face) && !/sans/.test(face)) return "serif";
  return "sans";
}

function readParagraphs(txBody: XNode | undefined, chain: (level: number) => TextDefaults, c: Ctx, scale = 1): Paragraph[] {
  const out: Paragraph[] = [];
  const counters: number[] = [];
  const autofit = child(child(txBody, "bodyPr"), "normAutofit");
  const fontScale = Number(attr(autofit, "fontScale") ?? 100000) / 100000;
  for (const p of children(txBody, "p")) {
    const pPr = child(p, "pPr");
    const level = Number(attr(pPr, "lvl") ?? 0);
    const d = chain(level);
    const spans: Span[] = [];
    let firstSize: number | undefined;
    for (const r of children(p)) {
      const n = r.name.split(":").pop();
      if (n !== "r" && n !== "br" && n !== "fld") continue;
      const rPr = child(r, "rPr");
      const sz = attr(rPr, "sz");
      const size = (sz ? Number(sz) / 100 : d.size ?? 18) * fontScale * scale;
      firstSize ??= size;
      if (n === "br") {
        spans.push({ text: "\n", size });
        continue;
      }
      const t = text(child(r, "t"));
      const cap = attr(rPr, "cap");
      spans.push(
        clean({
          text: cap === "all" ? t.toUpperCase() : t,
          size,
          bold: attr(rPr, "b") === "1" ? true : attr(rPr, "b") === "0" ? false : d.bold,
          italic: attr(rPr, "i") === "1" ? true : undefined,
          underline: attr(rPr, "u") && attr(rPr, "u") !== "none" ? true : undefined,
          strike: attr(rPr, "strike") && attr(rPr, "strike") !== "noStrike" ? true : undefined,
          color: color(rPr, c) ?? d.color,
          family: familyOf(rPr),
        }) as Span,
      );
    }
    const endSz = attr(child(p, "endParaRPr"), "sz");
    const size = firstSize ?? (endSz ? Number(endSz) / 100 : d.size ?? 18) * fontScale * scale;
    let marker: string | undefined;
    const buChar = child(pPr, "buChar");
    const buAuto = child(pPr, "buAutoNum");
    if (child(pPr, "buNone")) marker = undefined;
    else if (buChar) marker = attr(buChar, "char");
    else if (buAuto) {
      counters[level] = (counters[level] ?? Number(attr(buAuto, "startAt") ?? 1) - 1) + 1;
      counters.length = level + 1;
      const scheme = attr(buAuto, "type") ?? "arabicPeriod";
      const n = counters[level]!;
      marker = scheme.startsWith("alphaLc") ? `${String.fromCharCode(96 + n)}.` : scheme.startsWith("alphaUc") ? `${String.fromCharCode(64 + n)}.` : `${n}${scheme.endsWith("Paren") ? ")" : "."}`;
    } else if (d.bullet) marker = d.bullet;
    if (marker && /[-]/.test(marker)) marker = "•";
    const empty = !spans.some((s) => s.text.trim());
    out.push(
      clean({
        kind: "para" as const,
        spans: spans.length ? spans : [{ text: " ", size }],
        size,
        align: algnOf(attr(pPr, "algn")) ?? d.align,
        lineHeight: 1.15,
        spaceAfter: size * 0.25,
        marker: marker && !empty ? marker : undefined,
        indent: marker && !empty ? size * 1.1 + level * size : level ? level * size : undefined,
      }),
    );
  }
  return out;
}

function picture(node: XNode, rels: ReturnType<OoxmlPackage["rels"]>, c: Ctx): { bytes: Uint8Array; format: "png" | "jpg" } | undefined {
  const blip = descendants(node, "blip")[0];
  const id = attr(blip, "embed");
  const target = id ? rels.get(id)?.target : undefined;
  const bytes = target ? c.pkg.bytes(target) : undefined;
  if (!bytes) return undefined;
  const format = mediaFormat(bytes);
  if (!format) {
    c.skipped.images++;
    return undefined;
  }
  return { bytes, format };
}

function background(doc: XNode | undefined, rels: ReturnType<OoxmlPackage["rels"]>, c: Ctx): Pick<Slide, "background" | "backgroundImage"> | undefined {
  const bg = child(child(doc, "cSld"), "bg");
  if (!bg) return undefined;
  const bgPr = child(bg, "bgPr");
  if (bgPr) {
    const img = child(bgPr, "blipFill") ? picture(bgPr, rels, c) : undefined;
    if (img) return { backgroundImage: img };
    const col = color(bgPr, c);
    if (col) return { background: col };
  }
  const ref = child(bg, "bgRef");
  if (ref) {
    const col = color(ref, c);
    if (col) return { background: col };
  }
  return undefined;
}

export function readPptx(bytes: Uint8Array): Presentation {
  const pkg = new OoxmlPackage(bytes, "PowerPoint");
  const presPath = [...pkg.rels("").values()].find((r) => r.type === "officeDocument")?.target ?? "ppt/presentation.xml";
  const pres = root(pkg.xml(presPath));
  const presRels = pkg.rels(presPath);
  const sz = child(pres, "sldSz");
  const width = Number(attr(sz, "cx") ?? 12192000) / EMU_PER_PT;
  const height = Number(attr(sz, "cy") ?? 6858000) / EMU_PER_PT;
  const skipped = { images: 0 };
  const slides: Slide[] = [];

  for (const id of children(child(pres, "sldIdLst"), "sldId")) {
    const slidePath = presRels.get(relId(id) ?? "")?.target;
    const slideDoc = slidePath ? root(pkg.xml(slidePath)) : undefined;
    if (!slidePath || !slideDoc) continue;
    if (attr(slideDoc, "show") === "0") continue; // hidden slide
    const slideRels = pkg.rels(slidePath);
    const layoutPath = [...slideRels.values()].find((r) => r.type === "slideLayout")?.target;
    const layoutDoc = layoutPath ? root(pkg.xml(layoutPath)) : undefined;
    const layoutRels = layoutPath ? pkg.rels(layoutPath) : new Map();
    const masterPath = [...layoutRels.values()].find((r) => r.type === "slideMaster")?.target;
    const masterDoc = masterPath ? root(pkg.xml(masterPath)) : undefined;
    const masterRels = masterPath ? pkg.rels(masterPath) : new Map();
    const themePath = [...masterRels.values()].find((r) => r.type === "theme")?.target;
    const theme = readTheme(themePath ? root(pkg.xml(themePath)) : undefined);
    const clrMapNode = child(masterDoc, "clrMap");
    const clrMap: ColorMap = clrMapNode ? { ...clrMapNode.attrs } : { tx1: "dk1", bg1: "lt1", tx2: "dk2", bg2: "lt2" };
    const c: Ctx = { pkg, theme, clrMap, skipped };

    const layoutPh = placeholders(layoutDoc);
    const masterPh = placeholders(masterDoc);
    const txStyles = child(masterDoc, "txStyles");

    const slide: Slide = { shapes: [], notes: "" };
    Object.assign(slide, background(masterDoc, masterRels, c), background(layoutDoc, layoutRels, c), background(slideDoc, slideRels, c));

    // Non-placeholder pictures and shapes on the layout and master show through.
    const showMaster = attr(slideDoc, "showMasterSp") !== "0" && attr(layoutDoc, "showMasterSp") !== "0";
    const collect = (tree: XNode | undefined, rels: ReturnType<OoxmlPackage["rels"]>, inherited: boolean, group?: { ox: number; oy: number; sx: number; sy: number }) => {
      for (const node of children(tree)) {
        const kind = node.name.split(":").pop();
        if (kind === "grpSp") {
          const gPr = child(node, "grpSpPr");
          const xfrm = child(gPr, "xfrm");
          const box = xfrmOf(gPr);
          const chOff = child(xfrm, "chOff");
          const chExt = child(xfrm, "chExt");
          if (box && chOff && chExt) {
            const cx = Number(attr(chExt, "cx") ?? 1) / EMU_PER_PT || 1;
            const cy = Number(attr(chExt, "cy") ?? 1) / EMU_PER_PT || 1;
            const t = transform(box, group);
            collect(node, rels, inherited, { ox: t.x - (Number(attr(chOff, "x") ?? 0) / EMU_PER_PT) * (t.w / cx), oy: t.y - (Number(attr(chOff, "y") ?? 0) / EMU_PER_PT) * (t.h / cy), sx: t.w / cx, sy: t.h / cy });
          } else collect(node, rels, inherited, group);
          continue;
        }
        const ph = kind === "sp" || kind === "pic" ? placeholderOf(node) : undefined;
        if (inherited && ph) continue; // empty placeholders on layouts are prompts, not content
        if (kind === "sp") {
          const spPr = child(node, "spPr");
          let box = xfrmOf(spPr);
          const fromLayout = ph ? matchPlaceholder(layoutPh, ph) : undefined;
          const fromMaster = ph ? matchPlaceholder(masterPh, ph) : undefined;
          box ??= xfrmOf(child(fromLayout, "spPr")) ?? xfrmOf(child(fromMaster, "spPr"));
          if (!box) continue;
          box = transform(box, group);
          const isTitle = ph && (ph.type === "title" || ph.type === "ctrTitle");
          const masterStyle = isTitle ? child(txStyles, "titleStyle") : ph ? child(txStyles, "bodyStyle") : child(txStyles, "otherStyle");
          const chain = (level: number): TextDefaults => ({
            size: isTitle ? 44 : ph ? 28 - level * 4 : 18,
            color: theme[clrMap.tx1 ?? "dk1"] ?? [0, 0, 0],
            ...levelDefaults(masterStyle, level, c),
            ...levelDefaults(child(child(fromMaster, "txBody"), "lstStyle"), level, c),
            ...levelDefaults(child(child(fromLayout, "txBody"), "lstStyle"), level, c),
            ...levelDefaults(child(child(node, "txBody"), "lstStyle"), level, c),
            ...(isTitle ? { bold: undefined } : {}),
          });
          const geom = attr(child(spPr, "prstGeom"), "prst");
          const fill = child(spPr, "noFill") ? undefined : color(spPr, c) ?? styleColor(node, "fillRef", c);
          const ln = child(spPr, "ln");
          const lineColor = ln && !child(ln, "noFill") ? color(ln, c) : undefined;
          const line = lineColor ? { color: lineColor, width: Number(attr(ln, "w") ?? 12700) / EMU_PER_PT } : undefined;
          const txBody = child(node, "txBody");
          const paragraphs = readParagraphs(txBody, chain, c);
          const hasText = paragraphs.some((p) => p.spans.some((s) => s.text.trim()));
          if (fill || line) {
            slide.shapes.push({ kind: "shape", ...box, geometry: geom === "ellipse" ? "ellipse" : geom === "roundRect" ? "roundRect" : "rect", fill, line });
          }
          if (hasText) {
            const bodyPr = child(txBody, "bodyPr");
            const ins = (k: string, d: number) => Number(attr(bodyPr, k) ?? d) / EMU_PER_PT;
            const anchor = (attr(bodyPr, "anchor") ?? (isTitle ? "ctr" : "t")) as "t" | "ctr" | "b";
            slide.shapes.push({ kind: "text", ...box, paragraphs, anchor, inset: [ins("tIns", 45720), ins("rIns", 91440), ins("bIns", 45720), ins("lIns", 91440)] });
          }
        } else if (kind === "pic") {
          let box = xfrmOf(child(node, "spPr"));
          if (!box && ph) box = xfrmOf(child(matchPlaceholder(layoutPh, ph), "spPr"));
          const img = picture(node, rels, c);
          if (box && img) slide.shapes.push({ kind: "image", ...transform(box, group), ...img });
        } else if (kind === "graphicFrame") {
          const xfrm = child(node, "xfrm");
          const off = child(xfrm, "off");
          const ext = child(xfrm, "ext");
          const tbl = descendants(node, "tbl")[0];
          if (!off || !ext || !tbl) continue;
          const box = transform(
            { x: Number(attr(off, "x")) / EMU_PER_PT, y: Number(attr(off, "y")) / EMU_PER_PT, w: Number(attr(ext, "cx")) / EMU_PER_PT, h: Number(attr(ext, "cy")) / EMU_PER_PT },
            group,
          );
          const columns = children(child(tbl, "tblGrid"), "gridCol").map((g) => Number(attr(g, "w") ?? 1) / EMU_PER_PT);
          const rows = children(tbl, "tr").map((tr) =>
            children(tr, "tc").map((tc) => ({
              text: readParagraphs(child(tc, "txBody"), () => ({ size: 14, color: theme.dk1 ?? [0, 0, 0] }), c),
              fill: color(child(tc, "tcPr"), c),
            })),
          );
          slide.shapes.push({ kind: "table", ...box, rows, columns });
        }
      }
    };
    if (showMaster) {
      collect(child(child(masterDoc, "cSld"), "spTree"), masterRels, true);
      collect(child(child(layoutDoc, "cSld"), "spTree"), layoutRels, true);
    }
    collect(child(child(slideDoc, "cSld"), "spTree"), slideRels, false);

    const notesPath = [...slideRels.values()].find((r) => r.type === "notesSlide")?.target;
    const notesDoc = notesPath ? root(pkg.xml(notesPath)) : undefined;
    if (notesDoc) {
      for (const sp of descendants(child(child(notesDoc, "cSld"), "spTree"), "sp")) {
        if (placeholderOf(sp)?.type !== "body") continue;
        slide.notes = children(child(sp, "txBody"), "p")
          .map((p) => descendants(p, "t").map(text).join(""))
          .join("\n")
          .trim();
      }
    }
    slides.push(slide);
  }
  return { width, height, slides, skippedImages: skipped.images };
}

function styleColor(node: XNode, ref: string, c: Ctx): RGB | undefined {
  const r = child(child(node, "style"), ref);
  if (!r || attr(r, "idx") === "0") return undefined;
  return color(r, c);
}

function transform(b: Box, g?: { ox: number; oy: number; sx: number; sy: number }): Box {
  if (!g) return b;
  return { x: g.ox + b.x * g.sx, y: g.oy + b.y * g.sy, w: b.w * g.sx, h: b.h * g.sy };
}

