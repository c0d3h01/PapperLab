import { TOOL_MAP } from "../catalog/tools";
import type { Tool } from "../catalog/types";

/*
 * Which tools each programmatic surface offers. A tool is listed only once
 * it has been run end to end on that surface (tests/unit/api.test.ts for
 * Node, the Worker smoke test for the hosted server).
 *
 * Left out everywhere for now: tools that draw on a canvas (image editing,
 * redaction, comparison, PDF to images, scan clean-up, PDF/A, QR codes),
 * tools that need someone to place things on a page (Studio tools), OCR
 * and the AI tools.
 */

/** Runs in a Cloudflare Worker: pdf-lib, fflate and the Office readers only. */
export const HOSTED_TOOL_IDS = [
  "merge",
  "split",
  "remove-pages",
  "extract-pages",
  "rotate",
  "n-up",
  "booklet",
  "compress",
  "jpg-to-pdf",
  "word-to-pdf",
  "powerpoint-to-pdf",
  "excel-to-pdf",
  "page-numbers",
  "watermark",
  "metadata",
  "protect",
  "unlock",
  "fill-form",
  "export-form",
  "hash-file",
  "zip-files",
  "unzip",
  "base64",
  "format-json",
  "csv-to-json",
  "json-to-csv",
] as const;

/** Runs in Node on the person's own computer (the npm package). */
export const LOCAL_TOOL_IDS = [
  ...HOSTED_TOOL_IDS,
  "crop",
  "repair",
  "extract-images",
  "flatten",
  "pdf-to-word",
  "pdf-to-excel",
  "pdf-to-text",
  "pdf-to-markdown",
  "clean-image",
] as const;

export const hostedTools = (): Tool[] => HOSTED_TOOL_IDS.map((id) => TOOL_MAP[id]!);
export const localTools = (): Tool[] => LOCAL_TOOL_IDS.map((id) => TOOL_MAP[id]!);
