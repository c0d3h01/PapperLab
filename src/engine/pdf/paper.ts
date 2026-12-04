export const MM = 72 / 25.4;

export const PAPER_SIZES: Record<string, [number, number]> = {
  a3: [841.89, 1190.55],
  a4: [595.28, 841.89],
  a5: [419.53, 595.28],
  letter: [612, 792],
  legal: [612, 1008],
};

/** Resolves catalog paper codes like "A4P", "LetterL" or "a4". */
export function paperSize(code: unknown, fallback = "A4P"): [number, number] {
  const raw = String(code || fallback);
  const m = /^(a3|a4|a5|letter|legal)([pl])?$/i.exec(raw);
  const [w, h] = PAPER_SIZES[(m?.[1] ?? "a4").toLowerCase()]!;
  return m?.[2]?.toLowerCase() === "l" ? [h, w] : [w, h];
}
