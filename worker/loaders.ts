import type { ToolRun } from "../src/engine/types";

/*
 * The tools the hosted server can run. Only these modules are bundled into
 * the Worker: pdf-lib, fflate and the Office readers, no pdf.js, canvas or
 * OCR. Kept free of Worker types so unit tests can check it against
 * HOSTED_TOOL_IDS.
 */

/** Only pdf-lib, fflate and Office code is bundled into the Worker. */
export const HOSTED_LOADERS: Record<string, () => Promise<ToolRun>> = {
  merge: () => import("../src/engine/tools/organize").then((m) => m.merge),
  split: () => import("../src/engine/tools/organize").then((m) => m.split),
  "remove-pages": () => import("../src/engine/tools/organize").then((m) => m.removePages),
  "extract-pages": () => import("../src/engine/tools/organize").then((m) => m.extractPages),
  rotate: () => import("../src/engine/tools/organize").then((m) => m.rotate),
  "n-up": () => import("../src/engine/tools/organize").then((m) => m.nUp),
  booklet: () => import("../src/engine/tools/organize").then((m) => m.booklet),
  compress: () => import("../src/engine/tools/images").then((m) => m.compress),
  "jpg-to-pdf": () => import("../src/engine/tools/images").then((m) => m.imagesToPdf),
  "word-to-pdf": () => import("../src/engine/tools/office").then((m) => m.wordToPdf),
  "powerpoint-to-pdf": () => import("../src/engine/tools/office").then((m) => m.powerpointToPdf),
  "excel-to-pdf": () => import("../src/engine/tools/office").then((m) => m.excelToPdf),
  "page-numbers": () => import("../src/engine/tools/stamp").then((m) => m.pageNumbers),
  watermark: () => import("../src/engine/tools/stamp").then((m) => m.watermark),
  metadata: () => import("../src/engine/tools/document").then((m) => m.metadata),
  protect: () => import("../src/engine/tools/document").then((m) => m.protect),
  unlock: () => import("../src/engine/tools/document").then((m) => m.unlock),
  "fill-form": () => import("../src/engine/tools/document").then((m) => m.fillForm),
  "export-form": () => import("../src/engine/tools/document").then((m) => m.exportForm),
  "hash-file": () => import("../src/engine/tools/data").then((m) => m.hashFile),
  "zip-files": () => import("../src/engine/tools/data").then((m) => m.zipFiles),
  unzip: () => import("../src/engine/tools/data").then((m) => m.unzipFile),
  base64: () => import("../src/engine/tools/data").then((m) => m.base64),
  "format-json": () => import("../src/engine/tools/data").then((m) => m.formatJson),
  "csv-to-json": () => import("../src/engine/tools/data").then((m) => m.csvToJson),
  "json-to-csv": () => import("../src/engine/tools/data").then((m) => m.jsonToCsv),
};
