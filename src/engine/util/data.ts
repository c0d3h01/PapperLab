/*
 * Pure helpers for the Files & data tools: Base64, CSV, JSON and ICO. No DOM,
 * so Vitest runs them in Node.
 */

/* ------------------------------------------------------------ Base64 */

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_INDEX = (() => {
  const t = new Int16Array(128).fill(-1);
  for (let i = 0; i < 64; i++) t[B64.charCodeAt(i)] = i;
  t["-".charCodeAt(0)] = 62; // base64url
  t["_".charCodeAt(0)] = 63;
  return t;
})();

export function toBase64(bytes: Uint8Array, wrap = 0): string {
  const parts: string[] = [];
  let line = "";
  const push = (s: string) => {
    if (!wrap) return void parts.push(s);
    line += s;
    while (line.length >= wrap) {
      parts.push(line.slice(0, wrap), "\n");
      line = line.slice(wrap);
    }
  };
  for (let i = 0; i < bytes.length; i += 3 * 4096) {
    const end = Math.min(bytes.length, i + 3 * 4096);
    let chunk = "";
    for (let j = i; j < end; j += 3) {
      const a = bytes[j]!,
        b = bytes[j + 1],
        c = bytes[j + 2];
      const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
      chunk += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + (b === undefined ? "=" : B64[(n >> 6) & 63]!) + (c === undefined ? "=" : B64[n & 63]!);
    }
    push(chunk);
  }
  if (line) parts.push(line);
  return parts.join("").replace(/\n$/, "");
}

export interface DecodedBase64 {
  bytes: Uint8Array;
  /** MIME type from a data: URI prefix, when there was one. */
  mime?: string;
}

/** Decodes standard or URL-safe Base64, with or without padding, line breaks or a data: URI prefix. */
export function fromBase64(input: string): DecodedBase64 {
  let text = input.trim();
  let mime: string | undefined;
  const uri = /^data:([^;,]*)(?:;[^,]*)?,/i.exec(text);
  if (uri) {
    mime = uri[1] || undefined;
    text = text.slice(uri[0].length);
  }
  text = text.replace(/[\s]/g, "").replace(/=+$/, "");
  if (!text) throw new Error("empty");
  if (text.length % 4 === 1) throw new Error("length");
  const out = new Uint8Array(Math.floor((text.length * 3) / 4));
  let bits = 0,
    acc = 0,
    o = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    const v = code < 128 ? B64_INDEX[code]! : -1;
    if (v < 0) throw new Error(`character ${i + 1}`);
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (acc >> bits) & 0xff;
    }
  }
  return { bytes: out.subarray(0, o), mime };
}

/* ------------------------------------------------------------ file sniffing */

const SIGNATURES: [number[], string, string][] = [
  [[0x25, 0x50, 0x44, 0x46], "pdf", "application/pdf"],
  [[0x89, 0x50, 0x4e, 0x47], "png", "image/png"],
  [[0xff, 0xd8, 0xff], "jpg", "image/jpeg"],
  [[0x47, 0x49, 0x46, 0x38], "gif", "image/gif"],
  [[0x50, 0x4b, 0x03, 0x04], "zip", "application/zip"],
  [[0x1f, 0x8b], "gz", "application/gzip"],
  [[0x49, 0x44, 0x33], "mp3", "audio/mpeg"],
  [[0x00, 0x00, 0x01, 0x00], "ico", "image/x-icon"],
  [[0x42, 0x4d], "bmp", "image/bmp"],
];

const EXT_BY_MIME: Record<string, string> = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/svg+xml": "svg",
  "image/x-icon": "ico",
  "image/avif": "avif",
  "application/zip": "zip",
  "application/json": "json",
  "text/plain": "txt",
  "text/html": "html",
  "text/csv": "csv",
  "audio/mpeg": "mp3",
  "video/mp4": "mp4",
};

export const MIME_BY_EXT: Record<string, string> = Object.fromEntries(Object.entries(EXT_BY_MIME).map(([m, e]) => [e, m]));
Object.assign(MIME_BY_EXT, { jpeg: "image/jpeg", htm: "text/html", md: "text/markdown", xml: "application/xml", js: "text/javascript", css: "text/css", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation" });

export function looksLikeText(b: Uint8Array): boolean {
  if (!b.length) return true;
  try {
    const s = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(b.subarray(0, 4096));
    return !/[\u0000-\u0008\u000e-\u001a]/.test(s);
  } catch {
    // A multi-byte character cut at 4096 bytes is not a reason to call it binary.
    return b.length > 4096 && !b.subarray(0, 4000).some((x) => x < 9);
  }
}

/** Guesses an extension and MIME type from the first bytes, then from a declared MIME type. */
export function sniffFile(b: Uint8Array, declared?: string): { ext: string; mime: string } {
  for (const [sig, ext, mime] of SIGNATURES) if (sig.every((v, i) => b[i] === v)) return { ext, mime };
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && String.fromCharCode(...b.subarray(8, 12)) === "WEBP") return { ext: "webp", mime: "image/webp" };
  if (declared && EXT_BY_MIME[declared]) return { ext: EXT_BY_MIME[declared]!, mime: declared };
  if (looksLikeText(b)) {
    const head = new TextDecoder().decode(b.subarray(0, 256)).trimStart();
    if (head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) return { ext: "svg", mime: "image/svg+xml" };
    if (head.startsWith("{") || head.startsWith("[")) return { ext: "json", mime: "application/json" };
    return { ext: "txt", mime: "text/plain;charset=utf-8" };
  }
  return { ext: "bin", mime: "application/octet-stream" };
}

/* ------------------------------------------------------------ JSON */

/**
 * Offset of the first syntax error in `text`, or -1 when it is valid JSON.
 * Engines don't always report a position, so it is found here.
 */
export function jsonErrorOffset(text: string): number {
  let i = 0;
  const ws = () => {
    while (i < text.length && " \t\n\r".includes(text[i]!)) i++;
  };
  const fail = (): never => {
    throw i;
  };
  const value = (): void => {
    ws();
    const c = text[i];
    if (c === "{") {
      i++;
      ws();
      if (text[i] === "}") return void i++;
      for (;;) {
        ws();
        if (text[i] !== '"') fail();
        string();
        ws();
        if (text[i] !== ":") fail();
        i++;
        value();
        ws();
        if (text[i] === ",") i++;
        else if (text[i] === "}") return void i++;
        else fail();
      }
    } else if (c === "[") {
      i++;
      ws();
      if (text[i] === "]") return void i++;
      for (;;) {
        value();
        ws();
        if (text[i] === ",") i++;
        else if (text[i] === "]") return void i++;
        else fail();
      }
    } else if (c === '"') string();
    else if (c === "t" || c === "f" || c === "n") {
      const word = c === "t" ? "true" : c === "f" ? "false" : "null";
      if (text.startsWith(word, i)) i += word.length;
      else fail();
    } else {
      const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i, i + 400));
      if (!m) fail();
      i += m![0].length;
    }
  };
  const string = () => {
    i++;
    while (i < text.length) {
      const ch = text[i]!;
      if (ch === '"') return void i++;
      if (ch === "\\") {
        const e = text[i + 1];
        if (e === "u" && /^[0-9a-f]{4}$/i.test(text.slice(i + 2, i + 6))) i += 6;
        else if (e !== undefined && '"\\/bfnrt'.includes(e)) i += 2;
        else fail();
      } else if (ch < " ") fail();
      else i++;
    }
    fail();
  };
  try {
    value();
    ws();
    return i < text.length ? i : -1;
  } catch (at) {
    return typeof at === "number" ? at : 0;
  }
}

/** A readable location and reason for a JSON.parse error. */
export function jsonErrorAt(text: string, err: unknown): { line: number; column: number; reason: string } {
  const msg = String((err as Error)?.message ?? err);
  const offset = jsonErrorOffset(text);
  let line = 0,
    column = 0;
  if (offset >= 0) {
    const before = text.slice(0, offset);
    line = before.split("\n").length;
    column = offset - before.lastIndexOf("\n");
  }
  const found = offset >= text.length || offset < 0 ? "the text ends too early" : `unexpected ${JSON.stringify(text[offset])}`;
  const reason = /end of (JSON|data) input|Unterminated/i.test(msg) ? "the text ends too early" : found;
  return { line, column, reason: reason.charAt(0).toUpperCase() + reason.slice(1) };
}

/** Sorts object keys recursively; arrays keep their order. */
export function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value as object)
        .sort((a, b) => a.localeCompare(b))
        .map((k) => [k, sortKeys((value as Record<string, unknown>)[k])]),
    );
  }
  return value;
}

export function jsonStats(value: unknown): { depth: number; values: number } {
  let values = 0;
  const walk = (v: unknown, d: number): number => {
    values++;
    if (v && typeof v === "object") {
      let max = d;
      for (const c of Array.isArray(v) ? v : Object.values(v)) max = Math.max(max, walk(c, d + 1));
      return max;
    }
    return d;
  };
  return { depth: walk(value, 0), values };
}

/* ------------------------------------------------------------ CSV */

/** Picks the delimiter that splits the first lines into the most consistent number of columns. */
export function detectDelimiter(text: string): string {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 20);
  let best = ",",
    bestScore = -1;
  for (const d of [",", ";", "\t", "|"]) {
    const counts = lines.map((l) => parseCsv(l, d)[0]?.length ?? 1);
    if (!counts.length || counts[0]! < 2) continue;
    const same = counts.filter((c) => c === counts[0]).length;
    const score = same * 100 + counts[0]!;
    if (score > bestScore) {
      best = d;
      bestScore = score;
    }
  }
  return best;
}

/** RFC 4180 CSV: quoted fields, doubled quotes, line breaks inside quotes, CRLF or LF. */
export function parseCsv(text: string, delimiter = ","): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  for (; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field === "") quoted = true;
    else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.length > 1 || r[0] !== "");
}

/** Turns "42", "-1.5", "true" and "" into numbers, booleans and null; keeps "007" and "1e5x" as text. */
export function typedValue(s: string): unknown {
  const t = s.trim();
  if (t === "") return null;
  if (t === "true" || t === "false") return t === "true";
  if (/^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/.test(t) && t.length < 16) return Number(t);
  return s;
}

/** Unique, non-empty header names. */
export function headerNames(row: string[]): string[] {
  const seen = new Map<string, number>();
  return row.map((h, i) => {
    const base = h.trim() || `column_${i + 1}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n ? `${base}_${n + 1}` : base;
  });
}

/** Flattens nested objects into dot keys. Arrays of plain values stay arrays; others become JSON text. */
export function flatten(value: unknown, prefix = "", out: Record<string, unknown> = {}): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const entries = Object.entries(value as Record<string, unknown>);
    if (!entries.length && prefix) out[prefix] = "";
    for (const [k, v] of entries) flatten(v, prefix ? `${prefix}.${k}` : k, out);
  } else if (Array.isArray(value)) {
    out[prefix || "value"] = value.every((v) => v === null || typeof v !== "object") ? value : JSON.stringify(value);
  } else out[prefix || "value"] = value;
  return out;
}

/** Finds the list of records in parsed JSON: the value itself, or its first array property. */
export function recordsOf(json: unknown): unknown[] | null {
  if (Array.isArray(json)) return json;
  if (json && typeof json === "object") {
    const arr = Object.values(json).find(Array.isArray);
    return arr ? (arr as unknown[]) : [json];
  }
  return null;
}

/* ------------------------------------------------------------ ICO */

/** Packs PNG images into one .ico file (PNG-in-ICO, supported since Windows Vista and by every browser). */
export function buildIco(images: { size: number; png: Uint8Array }[]): Uint8Array {
  const head = 6 + images.length * 16;
  const total = head + images.reduce((n, i) => n + i.png.length, 0);
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  v.setUint16(2, 1, true); // type: icon
  v.setUint16(4, images.length, true);
  let offset = head;
  images.forEach((img, i) => {
    const e = 6 + i * 16;
    out[e] = img.size >= 256 ? 0 : img.size;
    out[e + 1] = img.size >= 256 ? 0 : img.size;
    v.setUint16(e + 4, 1, true); // colour planes
    v.setUint16(e + 6, 32, true); // bits per pixel
    v.setUint32(e + 8, img.png.length, true);
    v.setUint32(e + 12, offset, true);
    out.set(img.png, offset);
    offset += img.png.length;
  });
  return out;
}

/* ------------------------------------------------------------ colour */

function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 0;
  const n = parseInt(m[1]!, 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}

export function contrastRatio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

export function isDarker(a: string, b: string): boolean {
  return luminance(a) < luminance(b);
}
