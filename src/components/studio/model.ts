import type { Mark } from "~/engine/tools/annotate";

/*
 * Studio model. Every position is a fraction (0..1) of the page as it is
 * displayed (rotation and crop applied), origin top-left — the same
 * convention the engine's edit, sign, redact and crop tools accept.
 */

export type StudioMode = "edit" | "sign" | "organize" | "redact" | "crop";

export interface FracBox {
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type UIMark = (Mark | (FracBox & { type: "redact" }) | (FracBox & { type: "crop" })) & { id: string };
export type BoxMark = Extract<UIMark, { x: number; w: number }>;

export type DrawTool = "select" | "text" | "rect" | "ellipse" | "highlight" | "whiteout" | "line" | "arrow" | "ink" | "image" | "signature" | "redact" | "crop";

export interface PageInfo {
  /** Displayed size in PDF points (rotation applied). */
  width: number;
  height: number;
}

export interface Style {
  color: string;
  fill: string | null;
  strokeWidth: number;
  size: number;
  font: "sans" | "serif" | "mono";
  bold: boolean;
  italic: boolean;
  opacity: number;
  highlight: string;
}

export const DEFAULT_STYLE: Style = {
  color: "#1a1d21",
  fill: null,
  strokeWidth: 2,
  size: 14,
  font: "sans",
  bold: false,
  italic: false,
  opacity: 1,
  highlight: "#ffd400",
};

export const MODE_TOOLS: Record<StudioMode, DrawTool[]> = {
  edit: ["select", "text", "rect", "ellipse", "highlight", "whiteout", "line", "arrow", "ink", "image", "signature"],
  sign: ["select", "signature", "text"],
  organize: [],
  redact: ["select", "redact"],
  crop: ["crop"],
};

export const TOOL_LABEL: Record<DrawTool, string> = {
  select: "Select and move",
  text: "Text",
  rect: "Rectangle",
  ellipse: "Ellipse",
  highlight: "Highlight",
  whiteout: "White-out",
  line: "Line",
  arrow: "Arrow",
  ink: "Freehand",
  image: "Image",
  signature: "Signature",
  redact: "Redaction box",
  crop: "Crop area",
};

export const TOOL_ICON: Record<DrawTool, string> = {
  select: "cursor",
  text: "type",
  rect: "square",
  ellipse: "circle",
  highlight: "highlight",
  whiteout: "layers",
  line: "line",
  arrow: "arrow",
  ink: "pen",
  image: "image",
  signature: "sign",
  redact: "redact",
  crop: "crop",
};

export const uid = () => crypto.randomUUID().slice(0, 8);
export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

export function isBox(m: UIMark): m is BoxMark {
  return "w" in m;
}

/** Bounding box of any mark, in page fractions. */
export function bounds(m: UIMark): { x: number; y: number; w: number; h: number } {
  if ("w" in m) return { x: m.x, y: m.y, w: m.w, h: m.h };
  if (m.type === "ink") {
    const xs = m.points.map((p) => p[0]);
    const ys = m.points.map((p) => p[1]);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  return { x: Math.min(m.x1, m.x2), y: Math.min(m.y1, m.y2), w: Math.abs(m.x2 - m.x1), h: Math.abs(m.y2 - m.y1) };
}

/** Moves a mark by a fractional delta, in place. */
export function translate(m: UIMark, dx: number, dy: number) {
  if ("w" in m) {
    m.x = clamp(m.x + dx, 0, 1 - m.w);
    m.y = clamp(m.y + dy, 0, 1 - m.h);
  } else if (m.type === "ink") {
    m.points = m.points.map(([x, y]) => [x + dx, y + dy]);
  } else {
    m.x1 += dx;
    m.x2 += dx;
    m.y1 += dy;
    m.y2 += dy;
  }
}

/** Strips UI-only fields before handing marks to the engine. */
export function toEngine(marks: UIMark[]): Mark[] {
  return marks.filter((m) => m.type !== "redact" && m.type !== "crop").map(({ id: _id, ...rest }) => rest as Mark);
}

/** Reads an image file as a data URL, scaled down so huge photos do not bloat the PDF. */
export async function imageDataUrl(file: File, maxEdge = 2000): Promise<{ src: string; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const png = file.type === "image/png" || file.type === "image/gif" || file.type === "image/webp";
  return { src: canvas.toDataURL(png ? "image/png" : "image/jpeg", 0.9), width: canvas.width, height: canvas.height };
}
