import { type PDFPage, concatTransformationMatrix, popGraphicsState, pushGraphicsState } from "@cantoo/pdf-lib";

/** Size of the page as a viewer shows it: crop box, after /Rotate. */
export function displaySize(page: PDFPage): { width: number; height: number; rotation: number } {
  const box = page.getCropBox();
  const rotation = ((page.getRotation().angle % 360) + 360) % 360;
  const quarter = rotation === 90 || rotation === 270;
  return { width: quarter ? box.height : box.width, height: quarter ? box.width : box.height, rotation };
}

/**
 * Matrix [a b c d e f] taking "display space" (points, origin at the
 * bottom-left of the page as the viewer shows it) to PDF user space.
 */
export function displayMatrix(page: PDFPage): [number, number, number, number, number, number] {
  const { x: bx, y: by, width: bw, height: bh } = page.getCropBox();
  switch (displaySize(page).rotation) {
    case 90:
      return [0, 1, -1, 0, bx + bw, by];
    case 180:
      return [-1, 0, 0, -1, bx + bw, by + bh];
    case 270:
      return [0, -1, 1, 0, bx, by + bh];
    default:
      return [1, 0, 0, 1, bx, by];
  }
}

/**
 * Runs `draw` with the coordinate system set to display space, so callers
 * can place content as it appears regardless of rotation or crop.
 */
export async function inDisplaySpace<T>(page: PDFPage, draw: (size: { width: number; height: number }) => T | Promise<T>): Promise<T> {
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...displayMatrix(page)));
  try {
    return await draw(displaySize(page));
  } finally {
    page.pushOperators(popGraphicsState());
  }
}

/** Anchor point for a nine-way position code, inset by margin. */
export function anchor(code: string, size: { width: number; height: number }, w: number, h: number, margin: number) {
  const col = code.endsWith("l") ? 0 : code.endsWith("r") ? 2 : 1;
  const row = code.startsWith("t") ? 0 : code.startsWith("b") ? 2 : 1;
  const x = col === 0 ? margin : col === 2 ? size.width - margin - w : (size.width - w) / 2;
  const y = row === 0 ? size.height - margin - h : row === 2 ? margin : (size.height - h) / 2;
  return { x, y };
}

export function hexColor(value: unknown, fallback: [number, number, number] = [0.2, 0.2, 0.2]): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(value ?? "").trim());
  if (!m) return fallback;
  const n = parseInt(m[1]!, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
