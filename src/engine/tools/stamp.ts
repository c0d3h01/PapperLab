import { BlendMode, type PDFFont, type PDFImage, StandardFonts, degrees, rgb } from "@cantoo/pdf-lib";
import { invalid } from "../errors";
import { FontBook } from "../fonts";
import { anchor, hexColor, inDisplaySpace } from "../pdf/geometry";
import { encryptionNote, openPdf, savePdf } from "../pdf/open";
import { file, named } from "../util/files";
import { toEmbeddable } from "../util/image";
import { parsePageList } from "../util/pages";
import type { ToolRun } from "../types";

const num = (v: unknown, fallback: number) => (v !== "" && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : fallback);

const FONT_MAP: Record<string, StandardFonts> = {
  Helvetica: StandardFonts.Helvetica,
  "Times-Roman": StandardFonts.TimesRoman,
  Courier: StandardFonts.Courier,
};

export function roman(n: number): string {
  const table: [number, string][] = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
  let out = "";
  for (const [v, s] of table) while (n >= v) {
    out += s;
    n -= v;
  }
  return out;
}

export function pageLabel(format: string, n: number, total: number): string {
  switch (format) {
    case "n-of-total":
      return `${n} / ${total}`;
    case "page-n":
      return `Page ${n}`;
    case "page-n-of-total":
      return `Page ${n} of ${total}`;
    case "roman":
      return roman(n);
    default:
      return String(n);
  }
}

export const pageNumbers: ToolRun = async ([f], options) => {
  const doc = await openPdf(f!, options.password);
  const count = doc.getPageCount();
  let indices = parsePageList(options.pages, count, { unique: true }).sort((a, b) => a - b);
  if (options.skipFirst) indices = indices.filter((i) => i !== 0);
  const start = Math.max(1, Math.floor(num(options.start, 1)));
  const size = num(options.fontSize, 11);
  const margin = num(options.margin, 24);
  const color = rgb(...hexColor(options.color, [0.2, 0.2, 0.2]));
  const opacity = Math.min(1, Math.max(0.05, num(options.opacity, 1)));
  const font = await doc.embedFont(FONT_MAP[String(options.font)] ?? StandardFonts.Helvetica);
  const total = indices.length + start - 1;
  for (const [k, i] of indices.entries()) {
    const label = pageLabel(String(options.format ?? "n"), start + k, total);
    const page = doc.getPage(i);
    await inDisplaySpace(page, (s) => {
      const w = font.widthOfTextAtSize(label, size);
      const h = font.heightAtSize(size, { descender: false });
      const at = anchor(String(options.position ?? "bc"), s, w, h, margin);
      page.drawText(label, { x: at.x, y: at.y, size, font, color, opacity });
    });
  }
  return {
    files: [file(named(f!.name, "numbered", "pdf"), await savePdf(doc), "pdf")],
    report: [{ label: "Numbered", value: `${indices.length} page${indices.length === 1 ? "" : "s"}` }, ...encryptionNote(doc)],
  };
};

export const watermark: ToolRun = async ([f], options, { assets }) => {
  const doc = await openPdf(f!, options.password);
  const indices = parsePageList(options.pages, doc.getPageCount(), { unique: true });
  const opacity = Math.min(1, Math.max(0.02, num(options.opacity, 0.25)));
  const rotation = num(options.rotation, 45);
  const kind = options.kind === "image" ? "image" : "text";
  const tile = options.tile === true;
  let image: PDFImage | null = null;
  let segments: { text: string; font: PDFFont }[] = [];
  const size = num(options.fontSize, 56);

  if (kind === "image") {
    const asset = assets.image;
    if (!asset) throw invalid("Choose an image to use as the watermark.");
    const e = await toEmbeddable(asset.bytes, asset.name);
    image = e.kind === "png" ? await doc.embedPng(e.bytes) : await doc.embedJpg(e.bytes);
  } else {
    const text = String(options.text ?? "").trim();
    if (!text) throw invalid("Enter the watermark text.");
    const family = options.font === "Times-Roman" ? "serif" : options.font === "Courier" ? "mono" : "sans";
    segments = await new FontBook(doc).segments(text, family, true);
  }
  const color = rgb(...hexColor(options.color, [1, 0.36, 0.21]));

  for (const i of indices) {
    const page = doc.getPage(i);
    await inDisplaySpace(page, (s) => {
      let w: number;
      let h: number;
      if (image) {
        w = s.width * Math.min(1, Math.max(0.05, num(options.scale, 0.4)));
        h = (w / image.width) * image.height;
      } else {
        w = segments.reduce((sum, g) => sum + g.font.widthOfTextAtSize(g.text, size), 0);
        h = size * 0.72;
      }
      const draw = (cx: number, cy: number) => {
        // Rotate around the mark's centre.
        const rad = (rotation * Math.PI) / 180;
        const ox = cx - (w / 2) * Math.cos(rad) + (h / 2) * Math.sin(rad);
        const oy = cy - (w / 2) * Math.sin(rad) - (h / 2) * Math.cos(rad);
        if (image) {
          page.drawImage(image, { x: ox, y: oy, width: w, height: h, rotate: degrees(rotation), opacity, blendMode: BlendMode.Multiply });
        } else {
          let dx = 0;
          for (const g of segments) {
            page.drawText(g.text, {
              x: ox + dx * Math.cos(rad),
              y: oy + dx * Math.sin(rad),
              size,
              font: g.font,
              color,
              opacity,
              rotate: degrees(rotation),
            });
            dx += g.font.widthOfTextAtSize(g.text, size);
          }
        }
      };
      if (tile) {
        const stepX = w * 1.15 + 60;
        const stepY = Math.max(h, w * Math.abs(Math.sin((rotation * Math.PI) / 180))) + 90;
        for (let y = stepY / 2; y < s.height + stepY; y += stepY) {
          const shift = Math.round(y / stepY) % 2 ? stepX / 2 : 0;
          for (let x = shift; x < s.width + stepX; x += stepX) draw(x, y);
        }
      } else {
        const at = anchor(String(options.position ?? "c"), s, w, h, 36);
        draw(at.x + w / 2, at.y + h / 2);
      }
    });
  }
  return {
    files: [file(named(f!.name, "watermarked", "pdf"), await savePdf(doc), "pdf")],
    report: [{ label: "Watermarked", value: `${indices.length} page${indices.length === 1 ? "" : "s"}` }, ...encryptionNote(doc)],
  };
};
