import type { InputFile, OutputFile } from "~/engine/types";
import { formatBytes } from "~/engine/util/files";

/** A file the person picked, with a stable id for lists. */
export interface Picked extends InputFile {
  id: string;
  size: number;
  source: "device" | "handoff";
}

/** Per-file limit. Browsers can handle more, but memory on phones cannot. */
const MAX_FILE_BYTES = 512 * 1024 * 1024;

export async function readFile(f: File, source: Picked["source"] = "device"): Promise<Picked> {
  if (f.size > MAX_FILE_BYTES) throw new Error(`“${f.name}” is ${formatBytes(f.size)}; the limit is ${formatBytes(MAX_FILE_BYTES)}.`);
  return { id: crypto.randomUUID(), name: f.name, type: f.type || guessType(f.name), size: f.size, bytes: new Uint8Array(await f.arrayBuffer()), source };
}

function guessType(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return (
    {
      pdf: "application/pdf",
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      png: "image/png",
      webp: "image/webp",
      gif: "image/gif",
      tif: "image/tiff",
      tiff: "image/tiff",
      bmp: "image/bmp",
      avif: "image/avif",
      html: "text/html",
      htm: "text/html",
      csv: "text/csv",
      docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }[ext] ?? "application/octet-stream"
  );
}

/** Whether a file matches an `accept` string such as ".pdf,application/pdf,image/*". */
export function accepts(accept: string, name: string, type: string): boolean {
  if (!accept) return true;
  const ext = `.${name.split(".").pop()?.toLowerCase()}`;
  return accept.split(",").some((a) => {
    const rule = a.trim().toLowerCase();
    if (rule.startsWith(".")) return rule === ext;
    if (rule.endsWith("/*")) return type.startsWith(rule.slice(0, -1));
    return rule === type;
  });
}

export function download(file: OutputFile) {
  const url = URL.createObjectURL(new Blob([file.bytes as BlobPart], { type: file.type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/* -------------------------------------------------------------- handoff */

// Files carried from one page to the next (home → tool, tool → tool).
// Stored in IndexedDB for this tab only, and removed when read.
const DB = "tools";
const STORE = "handoff";

function db(): Promise<IDBDatabase> {
  // Drop the database left under the name used before the rename; it only
  // ever held short-lived handoffs.
  indexedDB.deleteDatabase("paperlab");
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function handOff(files: InputFile[]): Promise<void> {
  const d = await db();
  await new Promise<void>((resolve, reject) => {
    const tx = d.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put({ at: Date.now(), files: files.map((f) => ({ name: f.name, type: f.type, bytes: f.bytes })) }, "pending");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  sessionStorage.setItem("tools-handoff", "1");
}

export async function takeHandOff(): Promise<Picked[]> {
  if (!sessionStorage.getItem("tools-handoff")) return [];
  sessionStorage.removeItem("tools-handoff");
  const d = await db();
  return new Promise((resolve) => {
    const tx = d.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const req = store.get("pending");
    req.onsuccess = () => {
      store.delete("pending");
      const v = req.result as { at: number; files: InputFile[] } | undefined;
      // Ignore stale hand-offs (e.g. from a crashed tab).
      if (!v || Date.now() - v.at > 10 * 60_000) return resolve([]);
      resolve(v.files.map((f) => ({ ...f, id: crypto.randomUUID(), size: f.bytes.length, source: "handoff" as const })));
    };
    req.onerror = () => resolve([]);
  });
}
