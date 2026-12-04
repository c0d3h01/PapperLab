import { BlendMode, LineCapStyle, type PDFDocument, type PDFImage, type PDFPage, rgb } from "@cantoo/pdf-lib";
import { invalid } from "../errors";
import { Flow, heading, para } from "../layout/flow";
import { hexColor, inDisplaySpace } from "../pdf/geometry";
import { encryptionNote, openPdf, savePdf } from "../pdf/open";
import { paperSize } from "../pdf/paper";
import { file, named, textFile } from "../util/files";
import { toEmbeddable } from "../util/image";
import type { ToolRun } from "../types";

/*
 * Studio marks. Positions are fractions (0..1) of the page as displayed,
 * origin top-left, so the editor never needs to know about /Rotate or
 * crop boxes.
 */
interface Box {
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Mark =
  | (Box & { type: "text"; text: string; size: number; color: string; font: "sans" | "serif" | "mono"; bold?: boolean; italic?: boolean; align?: "left" | "center" | "right"; opacity?: number })
  | (Box & { type: "rect" | "ellipse"; stroke?: string | null; fill?: string | null; strokeWidth?: number; opacity?: number })
  | (Box & { type: "highlight"; color: string; opacity?: number })
  | (Box & { type: "whiteout" })
  | { type: "line" | "arrow"; page: number; x1: number; y1: number; x2: number; y2: number; color: string; width: number; opacity?: number }
  | { type: "ink"; page: number; points: [number, number][]; color: string; width: number; opacity?: number }
  | (Box & { type: "image" | "signature"; src: string });

function dataUrlBytes(src: string): Uint8Array {
  const m = /^data:[^;,]*(;base64)?,(.*)$/s.exec(src);
  if (!m) throw invalid("An image in the document could not be read.");
  if (!m[1]) return new TextEncoder().encode(decodeURIComponent(m[2]!));
  const bin = atob(m[2]!);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function drawMarks(doc: PDFDocument, marks: Mark[]) {
  const flow = new Flow(doc, { size: [612, 792] });
  const images = new Map<string, PDFImage>();
  const image = async (src: string) => {
    let img = images.get(src);
    if (!img) {
      const e = await toEmbeddable(dataUrlBytes(src), "image");
      img = e.kind === "png" ? await doc.embedPng(e.bytes) : await doc.embedJpg(e.bytes);
      images.set(src, img);
    }
    return img;
  };
  const byPage = new Map<number, Mark[]>();
  for (const m of marks) {
    if (!(m.page >= 0 && m.page < doc.getPageCount())) throw invalid(`A mark points at page ${m.page + 1}, which does not exist.`);
    byPage.set(m.page, [...(byPage.get(m.page) ?? []), m]);
  }
  for (const [index, list] of byPage) {
    const page: PDFPage = doc.getPage(index);
    await inDisplaySpace(page, async ({ width: W, height: H }) => {
      const X = (f: number) => f * W;
      const Y = (f: number) => H - f * H;
      for (const m of list) {
        const opacity = "opacity" in m && m.opacity !== undefined ? m.opacity : 1;
        switch (m.type) {
          case "text": {
            const color = hexColor(m.color, [0.08, 0.09, 0.11]);
            await flow.paragraph(
              {
                kind: "para",
                spans: [{ text: m.text, size: m.size, color, family: m.font, bold: m.bold, italic: m.italic }],
                align: m.align ?? "left",
                lineHeight: 1.2,
              },
              X(m.x),
              Math.max(X(m.w), m.size),
              { page, top: Y(m.y) },
            );
            break;
          }
          case "rect":
          case "ellipse": {
            const stroke = m.stroke ? rgb(...hexColor(m.stroke)) : undefined;
            const fill = m.fill ? rgb(...hexColor(m.fill)) : undefined;
            const common = { borderColor: stroke, borderWidth: stroke ? (m.strokeWidth ?? 2) : 0, color: fill, opacity, borderOpacity: opacity };
            if (m.type === "rect") page.drawRectangle({ x: X(m.x), y: Y(m.y + m.h), width: X(m.w), height: m.h * H, ...common });
            else page.drawEllipse({ x: X(m.x + m.w / 2), y: Y(m.y + m.h / 2), xScale: X(m.w) / 2, yScale: (m.h * H) / 2, ...common });
            break;
          }
          case "highlight":
            page.drawRectangle({ x: X(m.x), y: Y(m.y + m.h), width: X(m.w), height: m.h * H, color: rgb(...hexColor(m.color, [1, 0.84, 0.04])), opacity: m.opacity ?? 0.4, blendMode: BlendMode.Multiply });
            break;
          case "whiteout":
            page.drawRectangle({ x: X(m.x), y: Y(m.y + m.h), width: X(m.w), height: m.h * H, color: rgb(1, 1, 1) });
            break;
          case "line":
          case "arrow": {
            const color = rgb(...hexColor(m.color));
            const start = { x: X(m.x1), y: Y(m.y1) };
            const end = { x: X(m.x2), y: Y(m.y2) };
            page.drawLine({ start, end, thickness: m.width, color, opacity, lineCap: LineCapStyle.Round });
            if (m.type === "arrow") {
              const a = Math.atan2(end.y - start.y, end.x - start.x);
              const len = Math.max(8, m.width * 4);
              for (const s of [-1, 1]) {
                page.drawLine({ start: end, end: { x: end.x - len * Math.cos(a + (s * Math.PI) / 7), y: end.y - len * Math.sin(a + (s * Math.PI) / 7) }, thickness: m.width, color, opacity, lineCap: LineCapStyle.Round });
              }
            }
            break;
          }
          case "ink": {
            if (m.points.length < 2) break;
            const path = m.points.map(([px, py], i) => `${i ? "L" : "M"}${(px * W).toFixed(2)} ${(py * H).toFixed(2)}`).join(" ");
            page.drawSvgPath(path, { x: 0, y: H, borderColor: rgb(...hexColor(m.color)), borderWidth: m.width, borderOpacity: opacity, borderLineCap: LineCapStyle.Round });
            break;
          }
          case "image":
          case "signature": {
            const img = await image(m.src);
            page.drawImage(img, { x: X(m.x), y: Y(m.y + m.h), width: X(m.w), height: m.h * H });
            break;
          }
        }
      }
    });
  }
}

export const edit: ToolRun = async ([f], options) => {
  const marks = (Array.isArray(options.marks) ? options.marks : []) as Mark[];
  if (!marks.length) throw invalid("Add at least one mark before exporting.");
  const doc = await openPdf(f!, options.password);
  await drawMarks(doc, marks);
  return {
    files: [file(named(f!.name, "edited", "pdf"), await savePdf(doc), "pdf")],
    report: [{ label: "Marks", value: String(marks.length) }, ...encryptionNote(doc)],
  };
};

export async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const sign: ToolRun = async ([f], options) => {
  const marks = (Array.isArray(options.marks) ? options.marks : []) as Mark[];
  const signatures = marks.filter((m): m is Extract<Mark, { src: string }> => m.type === "signature");
  if (!signatures.length) throw invalid("Place your signature on a page before exporting.");
  const signer = String(options.signer ?? "").trim();
  const reason = String(options.reason ?? "").trim();
  const signedAt = new Date();
  const inputHash = await sha256(f!.bytes);
  const doc = await openPdf(f!, options.password);
  await drawMarks(doc, marks);

  if (options.certificate) {
    const flow = new Flow(doc, { size: paperSize("a4"), margin: 64 });
    await flow.newPage();
    await flow.addAll([
      heading("Signature certificate"),
      para(`Document: ${f!.name}`, { size: 11, spaceAfter: 4 }),
      para(`Signed by: ${signer || "(not given)"}`, { size: 11, spaceAfter: 4 }),
      ...(reason ? [para(`Reason: ${reason}`, { size: 11, spaceAfter: 4 })] : []),
      para(`Signed at: ${signedAt.toISOString()}`, { size: 11, spaceAfter: 4 }),
      para(`Pages signed: ${[...new Set(signatures.map((s) => s.page + 1))].join(", ")}`, { size: 11, spaceAfter: 12 }),
      para("SHA-256 of the original document", { size: 9, bold: true, spaceAfter: 2 }),
      para(inputHash, { size: 9, family: "mono", spaceAfter: 16 }),
      para(
        "This is an electronic signature applied in the browser with PaperLab. It records intent and the original document's fingerprint; it is not a certificate-based digital signature.",
        { size: 9, color: [0.35, 0.38, 0.4] },
      ),
    ]);
  }
  doc.setModificationDate(signedAt);
  const bytes = await savePdf(doc);
  const audit = {
    tool: "paperlab.sign",
    version: 2,
    document: f!.name,
    signer: signer || null,
    reason: reason || null,
    signedAt: signedAt.toISOString(),
    signatures: signatures.map((s) => ({ page: s.page + 1, box: { x: s.x, y: s.y, w: s.w, h: s.h } })),
    sha256: { original: inputHash, signed: await sha256(bytes) },
    certificatePage: Boolean(options.certificate),
  };
  return {
    files: [file(named(f!.name, "signed", "pdf"), bytes, "pdf"), textFile(named(f!.name, "signature-audit", "json"), JSON.stringify(audit, null, 2), "json")],
    report: [
      { label: "Signatures", value: String(signatures.length) },
      { label: "Original SHA-256", value: `${inputHash.slice(0, 16)}…` },
      ...encryptionNote(doc),
    ],
    data: audit,
  };
};

/** Used by the Studio to stamp marks before handing a document to another tool. */
export async function applyMarks(bytes: Uint8Array, marks: Mark[], password?: string) {
  const doc = await openPdf(bytes, password);
  await drawMarks(doc, marks);
  return savePdf(doc);
}

