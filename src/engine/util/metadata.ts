/*
 * Lossless metadata removal for JPEG, PNG and WebP. The pixel data is copied
 * byte for byte; only the containers' metadata blocks are dropped, so there is
 * no generation loss. Everything here is pure and runs in Node or a worker.
 */

export interface MetadataScan {
  /** EXIF block present (camera, dates, software). */
  exif: boolean;
  /** GPS coordinates inside the EXIF block. */
  gps: boolean;
  xmp: boolean;
  /** IPTC / Photoshop resource block. */
  iptc: boolean;
  /** Text comments (JPEG COM, PNG tEXt/zTXt/iTXt). */
  comments: boolean;
  /** EXIF orientation, 1 when absent. */
  orientation: number;
}

export interface StripResult {
  bytes: Uint8Array;
  found: MetadataScan;
}

const ascii = (b: Uint8Array, start: number, len: number) => String.fromCharCode(...b.subarray(start, start + len));

const emptyScan = (): MetadataScan => ({ exif: false, gps: false, xmp: false, iptc: false, comments: false, orientation: 1 });

/** Reads orientation and the GPS pointer from a TIFF-structured EXIF payload (after "Exif\0\0"). */
export function readExif(t: Uint8Array): { orientation: number; gps: boolean } {
  const out = { orientation: 1, gps: false };
  if (t.length < 8) return out;
  const le = t[0] === 0x49;
  const u16 = (o: number) => (le ? t[o]! | (t[o + 1]! << 8) : (t[o]! << 8) | t[o + 1]!);
  const u32 = (o: number) => (le ? (t[o]! | (t[o + 1]! << 8) | (t[o + 2]! << 16) | (t[o + 3]! << 24)) >>> 0 : ((t[o]! << 24) | (t[o + 1]! << 16) | (t[o + 2]! << 8) | t[o + 3]!) >>> 0);
  const ifd = u32(4);
  if (ifd + 2 > t.length) return out;
  const count = u16(ifd);
  for (let k = 0; k < count; k++) {
    const e = ifd + 2 + k * 12;
    if (e + 12 > t.length) break;
    const tag = u16(e);
    if (tag === 0x0112) out.orientation = u16(e + 8);
    if (tag === 0x8825 && u32(e + 8) > 0) out.gps = true;
  }
  return out;
}

/** A minimal APP1 EXIF segment that carries only the orientation tag. */
export function orientationSegment(orientation: number): Uint8Array {
  const tiff = [0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, orientation & 0xff, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00];
  const payload = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00, ...tiff];
  const len = payload.length + 2;
  return Uint8Array.from([0xff, 0xe1, len >> 8, len & 0xff, ...payload]);
}

/**
 * Drops APP1 (EXIF/XMP), APP13 (IPTC), COM and unknown APPn segments. Keeps
 * APP0 (JFIF), APP2 ICC profiles (colour would shift without them) and APP14
 * Adobe (needed to decode CMYK/YCCK correctly). A rotated photo keeps a tiny
 * orientation-only EXIF so it still displays the right way up.
 */
export function stripJpeg(b: Uint8Array): StripResult {
  const found = emptyScan();
  if (b[0] !== 0xff || b[1] !== 0xd8) throw new Error("not a JPEG");
  const keep: Uint8Array[] = [b.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) break;
    const marker = b[i + 1]!;
    if (marker === 0xff) {
      i++;
      continue;
    }
    // Start of scan: the rest is entropy-coded data, copied untouched.
    if (marker === 0xda) {
      keep.push(b.subarray(i));
      break;
    }
    const len = (b[i + 2]! << 8) | b[i + 3]!;
    const seg = b.subarray(i, i + 2 + len);
    const isApp = marker >= 0xe0 && marker <= 0xef;
    let drop = false;
    if (marker === 0xe1) {
      drop = true;
      if (ascii(b, i + 4, 4) === "Exif") {
        found.exif = true;
        const info = readExif(b.subarray(i + 10, i + 2 + len));
        found.gps ||= info.gps;
        found.orientation = info.orientation;
      } else if (ascii(b, i + 4, 28).startsWith("http://ns.adobe.com/")) {
        found.xmp = true;
      }
    } else if (marker === 0xed) {
      drop = true;
      found.iptc = true;
    } else if (marker === 0xfe) {
      drop = true;
      found.comments = true;
    } else if (isApp && marker !== 0xe0 && marker !== 0xe2 && marker !== 0xee) {
      drop = true;
    }
    if (!drop) keep.push(seg);
    i += 2 + len;
  }
  if (found.orientation > 1 && found.orientation <= 8) keep.splice(1, 0, orientationSegment(found.orientation));
  return { bytes: concat(keep), found };
}

const PNG_DROP = new Set(["tEXt", "zTXt", "iTXt", "eXIf", "tIME"]);

/** Drops PNG text, EXIF and timestamp chunks; colour and transparency chunks stay. */
export function stripPng(b: Uint8Array): StripResult {
  const found = emptyScan();
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const keep: Uint8Array[] = [b.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= b.length) {
    const len = dv.getUint32(i);
    const type = ascii(b, i + 4, 4);
    const end = i + 12 + len;
    if (type === "eXIf") {
      found.exif = true;
      const info = readExif(b.subarray(i + 8, i + 8 + len));
      found.gps ||= info.gps;
    } else if (type === "iTXt" && ascii(b, i + 8, 17) === "XML:com.adobe.xmp") {
      found.xmp = true;
    } else if (PNG_DROP.has(type) && type !== "tIME") {
      found.comments = true;
    }
    if (!PNG_DROP.has(type)) keep.push(b.subarray(i, end));
    i = end;
    if (type === "IEND") break;
  }
  return { bytes: concat(keep), found };
}

/** Drops WebP EXIF and XMP chunks and clears their flags in the VP8X header. */
export function stripWebp(b: Uint8Array): StripResult {
  const found = emptyScan();
  const keep: Uint8Array[] = [];
  let vp8x: Uint8Array | null = null;
  let i = 12;
  while (i + 8 <= b.length) {
    const type = ascii(b, i, 4);
    const len = b[i + 4]! | (b[i + 5]! << 8) | (b[i + 6]! << 16) | (b[i + 7]! << 24);
    const end = i + 8 + len + (len & 1);
    const chunk = b.slice(i, Math.min(end, b.length));
    if (type === "EXIF") {
      found.exif = true;
      const payload = chunk.subarray(8, 8 + len);
      const tiff = ascii(payload, 0, 4) === "Exif" ? payload.subarray(6) : payload;
      found.gps ||= readExif(tiff).gps;
    } else if (type === "XMP ") {
      found.xmp = true;
    } else {
      if (type === "VP8X") vp8x = chunk;
      keep.push(chunk);
    }
    i = end;
  }
  if (vp8x) vp8x[8] = vp8x[8]! & ~0x0c;
  const body = concat(keep);
  const out = new Uint8Array(12 + body.length);
  out.set(b.subarray(0, 12));
  out.set(body, 12);
  const size = out.length - 8;
  out[4] = size & 0xff;
  out[5] = (size >> 8) & 0xff;
  out[6] = (size >> 16) & 0xff;
  out[7] = (size >>> 24) & 0xff;
  return { bytes: out, found };
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
