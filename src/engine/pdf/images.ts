import {
  PDFArray,
  PDFDict,
  type PDFDocument,
  PDFName,
  PDFNumber,
  type PDFObject,
  PDFRawStream,
  PDFRef,
  PDFStream,
  decodePDFRawStream,
} from "@cantoo/pdf-lib";

/** An image XObject found on the pages, with the pages that use it. */
interface FoundImage {
  ref: PDFRef;
  stream: PDFRawStream;
  pages: number[];
  width: number;
  height: number;
}

const name = (o: PDFObject | undefined) => (o instanceof PDFName ? o.decodeText() : undefined);

export function filters(dict: PDFDict, doc: PDFDocument): string[] {
  const f = doc.context.lookup(dict.get(PDFName.of("Filter")));
  if (f instanceof PDFName) return [f.decodeText()];
  if (f instanceof PDFArray) return f.asArray().map((x) => name(doc.context.lookup(x)) ?? "");
  return [];
}

/** Walks page resources (including nested form XObjects) and lists images. */
export function findImages(doc: PDFDocument, pageIndices: number[]): FoundImage[] {
  const ctx = doc.context;
  const found = new Map<string, FoundImage>();
  const visit = (resources: PDFObject | undefined, page: number, seen: Set<string>) => {
    const res = ctx.lookup(resources);
    if (!(res instanceof PDFDict)) return;
    const xobjects = ctx.lookup(res.get(PDFName.of("XObject")));
    if (!(xobjects instanceof PDFDict)) return;
    for (const [, value] of xobjects.entries()) {
      if (!(value instanceof PDFRef) || seen.has(value.toString())) continue;
      seen.add(value.toString());
      const obj = ctx.lookup(value);
      if (!(obj instanceof PDFRawStream)) continue;
      const subtype = name(obj.dict.get(PDFName.of("Subtype")));
      if (subtype === "Image") {
        const key = value.toString();
        const entry = found.get(key);
        if (entry) {
          if (!entry.pages.includes(page)) entry.pages.push(page);
        } else {
          found.set(key, {
            ref: value,
            stream: obj,
            pages: [page],
            width: numberOf(ctx.lookup(obj.dict.get(PDFName.of("Width")))),
            height: numberOf(ctx.lookup(obj.dict.get(PDFName.of("Height")))),
          });
        }
      } else if (subtype === "Form") {
        visit(obj.dict.get(PDFName.of("Resources")), page, seen);
      }
    }
  };
  for (const i of pageIndices) visit(doc.getPage(i).node.Resources(), i, new Set());
  return [...found.values()];
}

function numberOf(o: PDFObject | undefined): number {
  return o instanceof PDFNumber ? o.asNumber() : 0;
}

/** Decoded image: either untouched encoded bytes or raw RGBA pixels. */
type DecodedImage =
  | { kind: "jpg"; bytes: Uint8Array; width: number; height: number; components: number }
  | { kind: "jp2"; bytes: Uint8Array; width: number; height: number; components: number }
  | { kind: "rgba"; data: Uint8Array; width: number; height: number; hasAlpha: boolean };

const SUPPORTED = new Set(["FlateDecode", "LZWDecode", "ASCII85Decode", "ASCIIHexDecode", "RunLengthDecode", "Fl", "LZW", "A85", "AHx", "RL"]);

/** Undoes PNG (10-15) and TIFF (2) predictors used with Flate/LZW. */
function unpredict(data: Uint8Array, parms: PDFDict | undefined, doc: PDFDocument): Uint8Array {
  if (!parms) return data;
  const get = (k: string, d: number) => numberOf(doc.context.lookup(parms.get(PDFName.of(k)))) || d;
  const predictor = get("Predictor", 1);
  if (predictor < 2) return data;
  const colors = get("Colors", 1);
  const bpc = get("BitsPerComponent", 8);
  const columns = get("Columns", 1);
  const bpp = Math.max(1, Math.ceil((colors * bpc) / 8));
  const rowBytes = Math.ceil((columns * colors * bpc) / 8);
  if (predictor === 2) {
    const out = data.slice();
    if (bpc !== 8) return out;
    for (let r = 0; r + rowBytes <= out.length; r += rowBytes) {
      for (let i = bpp; i < rowBytes; i++) out[r + i] = (out[r + i]! + out[r + i - bpp]!) & 255;
    }
    return out;
  }
  const rows = Math.floor(data.length / (rowBytes + 1));
  const out = new Uint8Array(rows * rowBytes);
  let prev = new Uint8Array(rowBytes);
  for (let r = 0; r < rows; r++) {
    const type = data[r * (rowBytes + 1)]!;
    const src = data.subarray(r * (rowBytes + 1) + 1, (r + 1) * (rowBytes + 1));
    const row = out.subarray(r * rowBytes, (r + 1) * rowBytes);
    for (let i = 0; i < rowBytes; i++) {
      const a = i >= bpp ? row[i - bpp]! : 0;
      const b = prev[i]!;
      const c = i >= bpp ? prev[i - bpp]! : 0;
      let v = src[i]!;
      if (type === 1) v += a;
      else if (type === 2) v += b;
      else if (type === 3) v += (a + b) >> 1;
      else if (type === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      row[i] = v & 255;
    }
    prev = row;
  }
  return out;
}

function decodedBytes(stream: PDFRawStream, doc: PDFDocument): Uint8Array | null {
  const fs = filters(stream.dict, doc);
  if (!fs.every((f) => SUPPORTED.has(f))) return null;
  const raw = fs.length ? decodePDFRawStream(stream).decode() : stream.contents;
  let parms = doc.context.lookup(stream.dict.get(PDFName.of("DecodeParms")));
  if (parms instanceof PDFArray) parms = doc.context.lookup(parms.get(parms.size() - 1));
  return unpredict(raw, parms instanceof PDFDict ? parms : undefined, doc);
}

interface ColorSpace {
  components: number;
  kind: "gray" | "rgb" | "cmyk" | "indexed";
  palette?: Uint8Array;
  base?: ColorSpace;
}

function colorSpace(obj: PDFObject | undefined, doc: PDFDocument): ColorSpace | null {
  const cs = doc.context.lookup(obj);
  const n = name(cs);
  if (n === "DeviceGray" || n === "G" || n === "CalGray") return { components: 1, kind: "gray" };
  if (n === "DeviceRGB" || n === "RGB" || n === "CalRGB") return { components: 3, kind: "rgb" };
  if (n === "DeviceCMYK" || n === "CMYK") return { components: 4, kind: "cmyk" };
  if (cs instanceof PDFArray) {
    const family = name(doc.context.lookup(cs.get(0)));
    if (family === "ICCBased") {
      const s = doc.context.lookup(cs.get(1));
      const N = s instanceof PDFStream ? numberOf(doc.context.lookup(s.dict.get(PDFName.of("N")))) : 3;
      return N === 1 ? { components: 1, kind: "gray" } : N === 4 ? { components: 4, kind: "cmyk" } : { components: 3, kind: "rgb" };
    }
    if (family === "CalRGB" || family === "Lab") return { components: 3, kind: "rgb" };
    if (family === "CalGray") return { components: 1, kind: "gray" };
    if (family === "Indexed" || family === "I") {
      const base = colorSpace(cs.get(1), doc);
      const lookup = doc.context.lookup(cs.get(3));
      let palette: Uint8Array | undefined;
      if (lookup instanceof PDFRawStream) palette = decodedBytes(lookup, doc) ?? undefined;
      else if (lookup && "asBytes" in lookup) palette = (lookup as { asBytes(): Uint8Array }).asBytes();
      if (!base || !palette) return null;
      return { components: 1, kind: "indexed", palette, base };
    }
  }
  return null;
}

/** Reads pixel samples of `bpc` bits per component into 0..255 values. */
function samples(data: Uint8Array, width: number, height: number, comps: number, bpc: number, scaleTo255 = true): Uint8Array {
  if (bpc === 8) return data;
  const out = new Uint8Array(width * height * comps);
  const rowBits = width * comps * bpc;
  const rowBytes = Math.ceil(rowBits / 8);
  const max = (1 << bpc) - 1;
  for (let y = 0; y < height; y++) {
    for (let i = 0; i < width * comps; i++) {
      const bit = i * bpc;
      const byte = data[y * rowBytes + (bit >> 3)] ?? 0;
      let v: number;
      if (bpc === 16) v = byte;
      else v = (byte >> (8 - bpc - (bit & 7))) & max;
      out[y * width * comps + i] = scaleTo255 && bpc < 8 ? Math.round((v * 255) / max) : v;
    }
  }
  return out;
}

function toRGBA(pixels: Uint8Array, w: number, h: number, cs: ColorSpace, decodeInvert: boolean): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  for (let p = 0; p < w * h; p++) {
    let r: number, g: number, b: number;
    if (cs.kind === "gray") r = g = b = pixels[p]!;
    else if (cs.kind === "rgb") {
      r = pixels[p * 3]!;
      g = pixels[p * 3 + 1]!;
      b = pixels[p * 3 + 2]!;
    } else if (cs.kind === "cmyk") {
      const c = pixels[p * 4]! / 255, m = pixels[p * 4 + 1]! / 255, y = pixels[p * 4 + 2]! / 255, k = pixels[p * 4 + 3]! / 255;
      r = 255 * (1 - c) * (1 - k);
      g = 255 * (1 - m) * (1 - k);
      b = 255 * (1 - y) * (1 - k);
    } else {
      const base = cs.base!;
      const idx = pixels[p]! * base.components;
      const pal = cs.palette!;
      if (base.kind === "gray") r = g = b = pal[idx] ?? 0;
      else if (base.kind === "cmyk") {
        const c = (pal[idx] ?? 0) / 255, m = (pal[idx + 1] ?? 0) / 255, y = (pal[idx + 2] ?? 0) / 255, k = (pal[idx + 3] ?? 0) / 255;
        r = 255 * (1 - c) * (1 - k);
        g = 255 * (1 - m) * (1 - k);
        b = 255 * (1 - y) * (1 - k);
      } else {
        r = pal[idx] ?? 0;
        g = pal[idx + 1] ?? 0;
        b = pal[idx + 2] ?? 0;
      }
    }
    if (decodeInvert) {
      r = 255 - r;
      g = 255 - g;
      b = 255 - b;
    }
    out[p * 4] = r;
    out[p * 4 + 1] = g;
    out[p * 4 + 2] = b;
    out[p * 4 + 3] = 255;
  }
  return out;
}

/** Decodes an image XObject. Returns null for formats we cannot read (CCITT, JBIG2). */
export function decodeImage(stream: PDFRawStream, doc: PDFDocument): DecodedImage | null {
  const d = stream.dict;
  const ctx = doc.context;
  const width = numberOf(ctx.lookup(d.get(PDFName.of("Width"))));
  const height = numberOf(ctx.lookup(d.get(PDFName.of("Height"))));
  if (!width || !height) return null;
  const fs = filters(d, doc);
  const last = fs[fs.length - 1];
  const cs = colorSpace(d.get(PDFName.of("ColorSpace")), doc);
  if (last === "DCTDecode" || last === "DCT") {
    if (fs.length > 1) return null;
    return { kind: "jpg", bytes: stream.contents, width, height, components: cs?.components ?? 3 };
  }
  if (last === "JPXDecode") return { kind: "jp2", bytes: stream.contents, width, height, components: cs?.components ?? 3 };

  const isMask = d.get(PDFName.of("ImageMask"));
  const bpc = numberOf(ctx.lookup(d.get(PDFName.of("BitsPerComponent")))) || 1;
  const data = decodedBytes(stream, doc);
  if (!data) return null;
  const decode = ctx.lookup(d.get(PDFName.of("Decode")));
  const invert = decode instanceof PDFArray && numberOf(ctx.lookup(decode.get(0))) === 1;

  let rgba: Uint8Array;
  if (isMask) {
    const s = samples(data, width, height, 1, 1);
    rgba = toRGBA(s, width, height, { components: 1, kind: "gray" }, !invert);
  } else {
    if (!cs) return null;
    const s = samples(data, width, height, cs.components, bpc, cs.kind !== "indexed");
    if (s.length < width * height * cs.components) return null;
    rgba = toRGBA(s, width, height, cs, invert);
  }

  // Soft mask: an 8-bit greyscale image used as alpha.
  let hasAlpha = false;
  const smask = ctx.lookup(d.get(PDFName.of("SMask")));
  if (smask instanceof PDFRawStream) {
    const m = decodeImage(smask, doc);
    if (m?.kind === "rgba" && m.width === width && m.height === height) {
      for (let p = 0; p < width * height; p++) rgba[p * 4 + 3] = m.data[p * 4]!;
      hasAlpha = true;
    }
  }
  return { kind: "rgba", data: rgba, width, height, hasAlpha };
}

/**
 * Deletes indirect objects no longer reachable from the trailer, e.g. images
 * replaced by recompression or pages removed earlier.
 */
export function collectGarbage(doc: PDFDocument): number {
  const ctx = doc.context;
  const live = new Set<string>();
  const stack: PDFObject[] = [];
  const t = ctx.trailerInfo;
  for (const v of [t.Root, t.Info, t.ID]) if (v) stack.push(v as PDFObject);
  while (stack.length) {
    const o = stack.pop()!;
    if (o instanceof PDFRef) {
      const key = o.toString();
      if (live.has(key)) continue;
      live.add(key);
      const target = ctx.lookup(o);
      if (target) stack.push(target);
    } else if (o instanceof PDFDict) {
      for (const [, v] of o.entries()) stack.push(v);
    } else if (o instanceof PDFArray) {
      for (const v of o.asArray()) stack.push(v);
    } else if (o instanceof PDFStream) {
      stack.push(o.dict);
    }
  }
  let removed = 0;
  for (const [ref] of ctx.enumerateIndirectObjects()) {
    if (!live.has(ref.toString())) {
      ctx.delete(ref);
      removed++;
    }
  }
  return removed;
}

/** FNV-1a over bytes, as a hex string. */
function hash(bytes: Uint8Array, seed = 0x811c9dc5): string {
  let h = seed;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i]!, 0x01000193);
  return (h >>> 0).toString(16);
}

/**
 * Points every reference to a byte-identical stream (same dictionary, same
 * data) at one copy, e.g. the same logo or font embedded once per merged
 * file. Returns how many duplicates were folded; collectGarbage removes them.
 */
export function dedupeStreams(doc: PDFDocument): number {
  const ctx = doc.context;
  let folded = 0;
  for (let pass = 0; pass < 3; pass++) {
    const canonical = new Map<string, PDFRef>();
    const replace = new Map<string, PDFRef>();
    for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
      if (!(obj instanceof PDFRawStream)) continue;
      const key = `${obj.contents.length}:${hash(obj.contents)}:${hash(new TextEncoder().encode(obj.dict.toString()))}`;
      const first = canonical.get(key);
      if (!first) canonical.set(key, ref);
      else if (bytesEqual((ctx.lookup(first) as PDFRawStream).contents, obj.contents)) replace.set(ref.toString(), first);
    }
    if (!replace.size) break;
    folded += replace.size;
    const swap = (o: PDFObject): PDFObject => (o instanceof PDFRef ? (replace.get(o.toString()) ?? o) : o);
    const walk = (o: PDFObject | undefined) => {
      if (o instanceof PDFDict) for (const [k, v] of o.entries()) {
        o.set(k, swap(v));
        if (!(v instanceof PDFRef)) walk(v);
      }
      else if (o instanceof PDFArray) o.asArray().forEach((v, i) => {
        o.set(i, swap(v));
        if (!(v instanceof PDFRef)) walk(v);
      });
      else if (o instanceof PDFStream) walk(o.dict);
    };
    for (const [, obj] of ctx.enumerateIndirectObjects()) walk(obj);
    const t = ctx.trailerInfo;
    if (t.Root instanceof PDFRef) t.Root = swap(t.Root);
    collectGarbage(doc);
  }
  return folded;
}

function bytesEqual(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
