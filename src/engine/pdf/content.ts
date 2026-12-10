import { PDFArray, PDFDict, type PDFDocument, PDFName, PDFNumber, type PDFObject, PDFRawStream, PDFRef, decodePDFRawStream } from "@cantoo/pdf-lib";

/*
 * A small content-stream reader: just enough of the PDF graphics model
 * (q, Q, cm, Do) to know how large each image is actually drawn. Text,
 * paths and colours are skipped.
 */

type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** a × b, PDF row-vector convention (apply a first, then b). */
function multiply(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[1] * b[2],
    a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2],
    a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4],
    a[4] * b[1] + a[5] * b[3] + b[5],
  ];
}

type Token = { kind: "num"; value: number } | { kind: "name"; value: string } | { kind: "op"; value: string } | { kind: "other" };

const WS = new Set([0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20]);
const DELIM = new Set([0x28, 0x29, 0x3c, 0x3e, 0x5b, 0x5d, 0x7b, 0x7d, 0x2f, 0x25]);

/** Tokens of a content stream. Strings, arrays and dictionaries come out as "other". */
export function* tokens(bytes: Uint8Array): Generator<Token> {
  let i = 0;
  const n = bytes.length;
  while (i < n) {
    const c = bytes[i]!;
    if (WS.has(c)) {
      i++;
    } else if (c === 0x25) {
      while (i < n && bytes[i] !== 0x0a && bytes[i] !== 0x0d) i++;
    } else if (c === 0x28) {
      // Literal string with nesting and escapes.
      let depth = 0;
      for (; i < n; i++) {
        const b = bytes[i]!;
        if (b === 0x5c) i++;
        else if (b === 0x28) depth++;
        else if (b === 0x29 && --depth === 0) break;
      }
      i++;
      yield { kind: "other" };
    } else if (c === 0x3c && bytes[i + 1] !== 0x3c) {
      while (i < n && bytes[i] !== 0x3e) i++;
      i++;
      yield { kind: "other" };
    } else if (c === 0x3c || c === 0x3e) {
      i += 2;
      yield { kind: "other" };
    } else if (c === 0x5b || c === 0x5d || c === 0x7b || c === 0x7d) {
      i++;
      yield { kind: "other" };
    } else if (c === 0x2f) {
      let j = i + 1;
      while (j < n && !WS.has(bytes[j]!) && !DELIM.has(bytes[j]!)) j++;
      yield { kind: "name", value: new TextDecoder("latin1").decode(bytes.subarray(i + 1, j)).replace(/#([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))) };
      i = j;
    } else {
      let j = i;
      while (j < n && !WS.has(bytes[j]!) && !DELIM.has(bytes[j]!)) j++;
      if (j === i) j++;
      const word = new TextDecoder("latin1").decode(bytes.subarray(i, j));
      i = j;
      if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) yield { kind: "num", value: Number(word) };
      else if (word === "BI") {
        // Inline image: skip to "EI" after the data.
        const id = indexOf(bytes, "ID", i);
        let k = id < 0 ? n : id + 3;
        for (; k < n - 1; k++) if (bytes[k] === 0x45 && bytes[k + 1] === 0x49 && WS.has(bytes[k - 1]!) && (k + 2 >= n || WS.has(bytes[k + 2]!))) break;
        i = k + 2;
        yield { kind: "op", value: "EI" };
      } else yield { kind: "op", value: word };
    }
  }
}

function indexOf(bytes: Uint8Array, s: string, from: number): number {
  outer: for (let i = from; i <= bytes.length - s.length; i++) {
    for (let k = 0; k < s.length; k++) if (bytes[i + k] !== s.charCodeAt(k)) continue outer;
    return i;
  }
  return -1;
}

function streamBytes(stream: PDFRawStream): Uint8Array | null {
  try {
    return decodePDFRawStream(stream).decode();
  } catch {
    return null;
  }
}

function pageContent(doc: PDFDocument, contents: PDFObject | undefined): Uint8Array[] {
  const c = doc.context.lookup(contents);
  if (c instanceof PDFRawStream) return [streamBytes(c)].filter((b): b is Uint8Array => Boolean(b));
  if (c instanceof PDFArray) return c.asArray().flatMap((x) => pageContent(doc, x));
  return [];
}

export interface DrawnSize {
  /** Largest width and height, in points, at which the image is drawn anywhere. */
  width: number;
  height: number;
}

/** For every image drawn by a page's content (including inside form XObjects), the largest size it is drawn at. */
export function imageDrawSizes(doc: PDFDocument): Map<string, DrawnSize> {
  const ctx = doc.context;
  const sizes = new Map<string, DrawnSize>();
  const run = (chunks: Uint8Array[], resources: PDFObject | undefined, start: Matrix, depth: number, path: Set<string>) => {
    const res = ctx.lookup(resources);
    const xobjects = res instanceof PDFDict ? ctx.lookup(res.get(PDFName.of("XObject"))) : undefined;
    let ctm = start;
    const stack: Matrix[] = [];
    const operands: Token[] = [];
    for (const bytes of chunks) {
      for (const t of tokens(bytes)) {
        if (t.kind !== "op") {
          operands.push(t);
          if (operands.length > 64) operands.shift();
          continue;
        }
        if (t.value === "q") stack.push(ctm);
        else if (t.value === "Q") ctm = stack.pop() ?? start;
        else if (t.value === "cm" && operands.length >= 6) {
          const m = operands.slice(-6).map((o) => (o.kind === "num" ? o.value : NaN)) as Matrix;
          if (m.every(Number.isFinite)) ctm = multiply(m, ctm);
        } else if (t.value === "Do" && xobjects instanceof PDFDict) {
          const nameTok = operands.at(-1);
          const ref = nameTok?.kind === "name" ? xobjects.get(PDFName.of(nameTok.value)) : undefined;
          const obj = ctx.lookup(ref);
          if (ref instanceof PDFRef && obj instanceof PDFRawStream) {
            const subtype = obj.dict.get(PDFName.of("Subtype"))?.toString();
            if (subtype === "/Image") {
              const key = ref.toString();
              const w = Math.hypot(ctm[0], ctm[1]);
              const h = Math.hypot(ctm[2], ctm[3]);
              const prev = sizes.get(key);
              sizes.set(key, { width: Math.max(prev?.width ?? 0, w), height: Math.max(prev?.height ?? 0, h) });
            } else if (subtype === "/Form" && depth < 8 && !path.has(ref.toString())) {
              const matrix = ctx.lookup(obj.dict.get(PDFName.of("Matrix")));
              const fm = matrix instanceof PDFArray ? (matrix.asArray().map((x) => (ctx.lookup(x) instanceof PDFNumber ? (ctx.lookup(x) as PDFNumber).asNumber() : 0)) as Matrix) : IDENTITY;
              const bytes = streamBytes(obj);
              if (bytes) run([bytes], obj.dict.get(PDFName.of("Resources")) ?? resources, multiply(fm, ctm), depth + 1, new Set([...path, ref.toString()]));
            }
          }
        }
        operands.length = 0;
      }
    }
  };
  for (const page of doc.getPages()) {
    const unit = page.node.get(PDFName.of("UserUnit"));
    const u = unit instanceof PDFNumber ? unit.asNumber() : 1;
    run(pageContent(doc, page.node.Contents()), page.node.Resources(), [u, 0, 0, u, 0, 0], 0, new Set());
  }
  return sizes;
}
