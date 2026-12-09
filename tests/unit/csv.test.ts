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
