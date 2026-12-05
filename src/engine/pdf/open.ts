import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { ToolError, needPassword } from "../errors";
import type { InputFile, ReportItem } from "../types";

const decrypted = new WeakSet<PDFDocument>();

/**
 * After a password-protected file is decrypted on load, its old security
 * dictionary is still an object in the file. Left in place it makes the
 * saved output look encrypted while its content is plain, which some
 * viewers reject. Remove it so outputs are cleanly unencrypted.
 */
function dropSecurityDictionary(doc: PDFDocument): number {
  let removed = 0;
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFDict && obj.get(PDFName.of("Filter")) === PDFName.of("Standard") && obj.has(PDFName.of("O")) && obj.has(PDFName.of("U"))) {
      doc.context.delete(ref);
      removed++;
    }
  }
  return removed;
}

/** A report line for tools whose source was encrypted. */
export function encryptionNote(...docs: PDFDocument[]): ReportItem[] {
  return docs.some((d) => decrypted.has(d))
    ? [{ label: "Protection", value: "The source was encrypted; the result is not. Use Protect PDF to lock it again.", tone: "warn" }]
    : [];
}

export function isPdf(bytes: Uint8Array): boolean {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, Math.min(1024, bytes.length)));
  return head.includes("%PDF-");
}

function looksLikePasswordError(error: unknown): boolean {
  const msg = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /encrypt|password|decrypt/i.test(msg);
}

/**
 * Opens a PDF with pdf-lib. Encrypted files open with the given password;
 * without one, an empty user password is tried first, because many
 * "protected" PDFs only restrict permissions and open for everyone.
 */
export async function openPdf(input: InputFile | Uint8Array, password?: unknown): Promise<PDFDocument> {
  const bytes = input instanceof Uint8Array ? input : input.bytes;
  const name = input instanceof Uint8Array ? "This file" : `“${input.name}”`;
  if (!isPdf(bytes)) throw new ToolError("not_pdf", `${name} is not a PDF.`);
  const pw = typeof password === "string" && password.length ? password : undefined;
  // Tolerant parsing: the first, pre-decryption pass over an encrypted file
  // meets ciphertext in object streams and must not throw on it.
  const base = { updateMetadata: false, throwOnInvalidObject: false, warnOnInvalidObjects: false } as const;

  const finish = (doc: PDFDocument, wasEncrypted: boolean) => {
    // A password given for an unencrypted file is simply ignored.
    if (wasEncrypted && dropSecurityDictionary(doc) > 0) decrypted.add(doc);
    return doc;
  };
  try {
    if (pw === undefined) return finish(await PDFDocument.load(bytes, base), false);
    return finish(await PDFDocument.load(bytes, { ...base, password: pw }), true);
  } catch (error) {
    if (!looksLikePasswordError(error)) throw damaged(name, error);
    if (pw !== undefined) throw needPassword(true);
  }
  try {
    return finish(await PDFDocument.load(bytes, { ...base, password: "" }), true);
  } catch (error) {
    if (looksLikePasswordError(error)) throw needPassword(false);
    throw damaged(name, error);
  }
}

function damaged(name: string, error: unknown): ToolError {
  const detail = error instanceof Error ? error.message : String(error);
  return new ToolError("damaged", `${name} could not be read (${detail.slice(0, 140)}). Try Repair PDF first.`);
}

/** Saves with object streams, which is smaller for nearly every document. */
export async function savePdf(doc: PDFDocument, { objectStreams = true } = {}): Promise<Uint8Array> {
  doc.setProducer("PaperLab (pappers.harshalsawant.com)");
  doc.setModificationDate(new Date());
  return doc.save({ useObjectStreams: objectStreams, addDefaultPage: false });
}
