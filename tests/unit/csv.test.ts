import { describe, expect, it } from "vitest";
import { csvCell } from "~/engine/util/files";

describe("csvCell", () => {
  it("neutralises text a spreadsheet would run as a formula", () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvCell("+cmd")).toBe("'+cmd");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("-2+3")).toBe("'-2+3");
  });
  it("leaves numbers and ordinary text alone", () => {
    expect(csvCell("-12.5")).toBe("-12.5");
    expect(csvCell("+44")).toBe("+44");
    expect(csvCell("Paper, A4")).toBe('"Paper, A4"');
    expect(csvCell(["a", "b"])).toBe("a; b");
    expect(csvCell(null)).toBe("");
    expect(csvCell(true)).toBe("true");
  });
});

import { parseNumber } from "~/engine/office/write";

describe("parseNumber", () => {
  it("reads amounts, negatives in parentheses, currency and percentages", () => {
    expect(parseNumber("1,234.50")).toEqual({ value: 1234.5, percent: false });
    expect(parseNumber("(1,200)")).toEqual({ value: -1200, percent: false });
    expect(parseNumber("$19.99")).toEqual({ value: 19.99, percent: false });
    expect(parseNumber("-€5")).toEqual({ value: -5, percent: false });
    expect(parseNumber("12.5%")).toEqual({ value: 0.125, percent: true });
  });
  it("leaves codes and words as text", () => {
    expect(parseNumber("00501")).toBeNull();
    expect(parseNumber("12 apples")).toBeNull();
    expect(parseNumber("1.2.3")).toBeNull();
    expect(parseNumber("")).toBeNull();
  });
});
