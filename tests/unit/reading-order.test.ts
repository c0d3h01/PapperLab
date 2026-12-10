import { describe, expect, it } from "vitest";
import type { PageText } from "~/engine/pdf/pdfjs";
import { pagePlainText, structure, tableRows } from "~/engine/text/structure";

const run = (text: string, x: number, y: number, size = 10) => ({ text, x, y, w: text.length * size * 0.5, size, font: "", bold: false, italic: false });

const left = ["The first column starts here and", "continues with a second line of", "text that ends the left column."];
const right = ["The second column begins at the", "top of the page and keeps going", "until the right column is done."];

function twoColumns(withHeading = false): PageText {
  const runs = [];
  if (withHeading) runs.push(run("A heading that spans both columns of the page", 50, 60, 14));
  left.forEach((t, i) => runs.push(run(t, 50, 100 + i * 12)));
  right.forEach((t, i) => runs.push(run(t, 330, 100 + i * 12)));
  if (withHeading) runs.push(run("A closing line that also spans the full width of the page, both columns", 50, 200));
  return { width: 600, height: 800, runs };
}

describe("reading order", () => {
  it("reads a two-column page column by column", () => {
    expect(pagePlainText(twoColumns()).split("\n")).toEqual([...left, ...right]);
  });

  it("keeps full-width lines above and below the columns in place", () => {
    const lines = pagePlainText(twoColumns(true)).split("\n");
    expect(lines[0]).toMatch(/^A heading/);
    expect(lines.slice(1, 4)).toEqual(left);
    expect(lines.slice(4, 7)).toEqual(right);
    expect(lines[7]).toMatch(/^A closing line/);
  });

  it("joins each column into its own paragraph", () => {
    const paras = structure([twoColumns()]).filter((b) => b.kind === "para");
    expect(paras).toHaveLength(2);
    expect(paras[0]!.kind === "para" && paras[0]!.text).toBe(left.join(" "));
  });

  it("leaves tables row by row", () => {
    const rows = [["Item", "Qty", "Price"], ["Paper", "10", "4.50"], ["Ink", "2", "19.99"], ["Staples", "100", "0.02"]];
    const page: PageText = { width: 600, height: 800, runs: rows.flatMap((r, i) => r.map((c, k) => run(c, 50 + k * 120, 100 + i * 14))) };
    expect(pagePlainText(page).split("\n")).toEqual(rows.map((r) => r.join(" ")));
    expect(tableRows(page)).toEqual(rows);
  });
});

describe("table columns", () => {
  it("keeps right-aligned numbers in one column", () => {
    const right = (text: string, edge: number, y: number) => ({ ...run(text, 0, y), x: edge - text.length * 5 });
    const page: PageText = {
      width: 600,
      height: 800,
      runs: [
        run("Item", 50, 100), right("Amount", 400, 100),
        run("Paper", 50, 114), right("4.50", 400, 114),
        run("Ink cartridges", 50, 128), right("1,219.99", 400, 128),
        run("Staples", 50, 142), right("(100.00)", 400, 142),
      ],
    };
    expect(tableRows(page)).toEqual([["Item", "Amount"], ["Paper", "4.50"], ["Ink cartridges", "1,219.99"], ["Staples", "(100.00)"]]);
  });
});
