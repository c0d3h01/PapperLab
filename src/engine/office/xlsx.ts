import { attr, child, children, descendants, text, type XNode } from "../util/xml";
import { OoxmlPackage, relId, root } from "./package";

/*
 * XLSX and CSV reader: sheets become grids of display strings, using the
 * workbook's number formats for dates, percentages, decimals and
 * thousands separators. Empty edges are trimmed.
 */

export interface Sheet {
  name: string;
  rows: string[][];
  /** Column widths in characters. */
  widths: number[];
  /** Right-align numeric columns. */
  numeric: boolean[];
}

export function columnIndex(ref: string): number {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, "").toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export function columnName(i: number): string {
  let s = "";
  for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}

const BUILTIN_FORMATS: Record<number, string> = {
  1: "0",
  2: "0.00",
  3: "#,##0",
  4: "#,##0.00",
  9: "0%",
  10: "0.00%",
  11: "0.00E+00",
  14: "yyyy-mm-dd",
  15: "d-mmm-yy",
  16: "d-mmm",
  17: "mmm-yy",
  18: "h:mm AM/PM",
  19: "h:mm:ss AM/PM",
  20: "h:mm",
  21: "h:mm:ss",
  22: "yyyy-mm-dd h:mm",
  37: "#,##0 ;(#,##0)",
  38: "#,##0 ;[Red](#,##0)",
  39: "#,##0.00;(#,##0.00)",
  40: "#,##0.00;[Red](#,##0.00)",
  45: "mm:ss",
  46: "[h]:mm:ss",
  47: "mmss.0",
  49: "@",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function serialToDate(serial: number, date1904: boolean): Date {
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  return new Date(epoch + Math.round(serial * 86400000));
}

function isDateFormat(fmt: string): boolean {
  const stripped = fmt.replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
  return /[dmyhs]/i.test(stripped) && !/[0#]/.test(stripped);
}

function formatDate(d: Date, fmt: string): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const Y = d.getUTCFullYear();
  const M = d.getUTCMonth();
  const D = d.getUTCDate();
  const h = d.getUTCHours();
  const m = d.getUTCMinutes();
  const s = d.getUTCSeconds();
  const f = fmt.replace(/"[^"]*"|\[[^\]]*\]|\\/g, "").toLowerCase();
  const hasDate = /[dy]/.test(f) || /m{3,}/.test(f);
  const hasTime = /h|s/.test(f);
  let out = "";
  if (hasDate) {
    out = /mmm/.test(f) ? `${D} ${MONTHS[M]} ${Y}` : `${Y}-${pad(M + 1)}-${pad(D)}`;
    if (!/y/.test(f)) out = `${D} ${MONTHS[M]}`;
  }
  if (hasTime) {
    const ampm = /am\/pm/.test(f);
    const hh = ampm ? ((h + 11) % 12) + 1 : h;
    const t = `${ampm ? hh : pad(hh)}:${pad(m)}${/s/.test(f) ? `:${pad(s)}` : ""}${ampm ? (h < 12 ? " AM" : " PM") : ""}`;
    out = out ? `${out} ${t}` : t;
  }
  return out || `${Y}-${pad(M + 1)}-${pad(D)}`;
}

export function formatValue(v: number, fmt: string | undefined, date1904 = false): string {
  if (!fmt || fmt === "General" || fmt === "@") {
    if (Number.isInteger(v)) return String(v);
    const s = v.toPrecision(10);
    return String(Number(s));
  }
  if (isDateFormat(fmt)) return formatDate(serialToDate(v, date1904), fmt);
  // Use the positive section of the format.
  const sections = fmt.split(";");
  let section = sections[0]!;
  let value = v;
  if (v < 0 && sections[1]) {
    section = sections[1];
    value = -v;
  }
  const clean = section.replace(/\[[^\]]*\]|"[^"]*"|\\.|_.|\*./g, (m) => (m.startsWith('"') ? m.slice(1, -1) : m.startsWith("\\") ? m.slice(1) : ""));
  if (/E\+/i.test(clean)) {
    const decimals = (/\.(0+)/.exec(clean)?.[1] ?? "").length;
    return value.toExponential(decimals).toUpperCase().replace("E+", "E+");
  }
  const percent = clean.includes("%");
  if (percent) value *= 100;
  const numPart = /[#0,.]+/.exec(clean)?.[0] ?? "0";
  const decimals = (/\.([0#]+)/.exec(numPart)?.[1] ?? "").length;
  const minDecimals = (/\.(0+)/.exec(numPart)?.[1] ?? "").length;
  const grouping = /[#0],[#0]/.test(numPart);
  let body = value.toLocaleString("en-US", { minimumFractionDigits: minDecimals, maximumFractionDigits: decimals, useGrouping: grouping });
  if (v < 0 && !sections[1]) body = body.startsWith("-") ? body : `-${body}`;
  return clean.replace(/[#0,.?]+%?/, body + (percent ? "%" : "")).replace(/%(?=.*%)/, "");
}

export function readXlsx(bytes: Uint8Array): Sheet[] {
  const pkg = new OoxmlPackage(bytes, "Excel");
  const wbPath = [...pkg.rels("").values()].find((r) => r.type === "officeDocument")?.target ?? "xl/workbook.xml";
  const wb = root(pkg.xml(wbPath));
  const wbRels = pkg.rels(wbPath);
  const relOf = (type: string) => [...wbRels.values()].find((r) => r.type === type)?.target;
  const date1904 = attr(child(wb, "workbookPr"), "date1904") === "1";

  // Rich text runs are concatenated; phonetic guides (rPh) are skipped.
  const shared = children(root(pkg.xml(relOf("sharedStrings") ?? "xl/sharedStrings.xml")), "si").map((si) =>
    [child(si, "t"), ...children(si, "r").map((r) => child(r, "t"))].map(text).join(""),
  );

  const styles = root(pkg.xml(relOf("styles") ?? "xl/styles.xml"));
  const custom = new Map<number, string>();
  for (const f of children(child(styles, "numFmts"), "numFmt")) custom.set(Number(attr(f, "numFmtId")), attr(f, "formatCode") ?? "General");
  const xfFormats = children(child(styles, "cellXfs"), "xf").map((xf) => {
    const id = Number(attr(xf, "numFmtId") ?? 0);
    return custom.get(id) ?? BUILTIN_FORMATS[id];
  });

  const sheets: Sheet[] = [];
  for (const s of children(child(wb, "sheets"), "sheet")) {
    if (attr(s, "state") === "hidden" || attr(s, "state") === "veryHidden") continue;
    const path = wbRels.get(relId(s) ?? "")?.target;
    const ws = path ? root(pkg.xml(path)) : undefined;
    if (!ws) continue;
    const grid: string[][] = [];
    const numericCount: number[] = [];
    const textCount: number[] = [];
    for (const row of children(child(ws, "sheetData"), "row")) {
      if (attr(row, "hidden") === "1") continue;
      const r = Number(attr(row, "r") ?? grid.length + 1) - 1;
      const cells: string[] = (grid[r] = grid[r] ?? []);
      let next = 0;
      for (const c of children(row, "c")) {
        const ref = attr(c, "r");
        const col = ref ? columnIndex(ref) : next;
        next = col + 1;
        const t = attr(c, "t") ?? "n";
        const v = text(child(c, "v"));
        let display = "";
        if (t === "s") display = shared[Number(v)] ?? "";
        else if (t === "inlineStr") display = descendants(child(c, "is"), "t").map(text).join("");
        else if (t === "str") display = v;
        else if (t === "b") display = v === "1" ? "TRUE" : "FALSE";
        else if (t === "e") display = v;
        else if (v !== "") {
          const fmt = xfFormats[Number(attr(c, "s") ?? 0)];
          display = formatValue(Number(v), fmt, date1904);
          numericCount[col] = (numericCount[col] ?? 0) + 1;
        }
        if (display && t !== "n") textCount[col] = (textCount[col] ?? 0) + 1;
        cells[col] = display;
      }
    }
    // Merged cells keep the value in the top-left cell only; nothing to do.
    const widths: number[] = [];
    for (const colEl of children(child(ws, "cols"), "col")) {
      const min = Number(attr(colEl, "min") ?? 1) - 1;
      const max = Number(attr(colEl, "max") ?? min + 1) - 1;
      const w = attr(colEl, "hidden") === "1" ? 0 : Number(attr(colEl, "width") ?? 8.43);
      for (let i = min; i <= Math.min(max, 200); i++) widths[i] = w;
    }
    const sheet = trim({ name: attr(s, "name") ?? `Sheet ${sheets.length + 1}`, rows: Array.from(grid, (r) => r ?? []), widths, numeric: [] });
    sheet.numeric = sheet.widths.map((_, i) => (numericCount[i + sheet.offset] ?? 0) > (textCount[i + sheet.offset] ?? 0) - 1 && (numericCount[i + sheet.offset] ?? 0) > 0);
    sheets.push({ name: sheet.name, rows: sheet.rows, widths: sheet.widths, numeric: sheet.numeric });
  }
  return sheets;
}

/** Removes empty rows/columns around the data and fills holes with "". */
function trim(s: Sheet): Sheet & { offset: number } {
  let rows = Array.from(s.rows, (r) => Array.from({ length: r?.length ?? 0 }, (_, i) => r?.[i] ?? ""));
  while (rows.length && rows.at(-1)!.every((c) => !c)) rows.pop();
  while (rows.length && rows[0]!.every((c) => !c)) rows.shift();
  const used = rows.reduce((m, r) => {
    let last = r.length - 1;
    while (last >= 0 && !r[last]) last--;
    return Math.max(m, last + 1);
  }, 0);
  let first = used;
  for (const r of rows) {
    const i = r.findIndex((c) => c);
    if (i >= 0) first = Math.min(first, i);
  }
  if (first === used) first = 0;
  rows = rows.map((r) => Array.from({ length: used - first }, (_, i) => r[i + first] ?? ""));
  const widths = Array.from({ length: used - first }, (_, i) => {
    const w = s.widths[i + first];
    const content = Math.max(4, ...rows.map((r) => Math.min(48, r[i]!.length + 1)));
    return w === 0 ? 0 : w ? Math.max(w, Math.min(content, w * 1.5)) : Math.min(content, 40);
  });
  return { name: s.name, rows, widths, numeric: [], offset: first };
}

/** RFC 4180 CSV with delimiter detection (comma, semicolon, tab, pipe). */
export function readCsv(textIn: string, name = "Sheet 1"): Sheet[] {
  const src = textIn.replace(/^﻿/, "");
  const sample = src.slice(0, 4096);
  const delims = [",", ";", "\t", "|"];
  const delim = delims.map((d) => [d, sample.split("\n").slice(0, 10).reduce((a, l) => a + l.split(d).length - 1, 0)] as const).sort((a, b) => b[1] - a[1])[0]![0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delim) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const t = trim({ name, rows, widths: [], numeric: [] });
  const numeric = t.widths.map((_, i) => {
    const vals = t.rows.slice(1).map((r) => r[i]!).filter(Boolean);
    return vals.length > 0 && vals.every((v) => /^[-+]?[\d,.]+%?$/.test(v.trim()));
  });
  return [{ name: t.name, rows: t.rows, widths: t.widths, numeric }];
}
