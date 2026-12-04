/*
 * Optional Google Drive import and save, entirely in the browser.
 *
 * Inert unless the site is built with PUBLIC_GOOGLE_CLIENT_ID,
 * PUBLIC_GOOGLE_API_KEY and PUBLIC_GOOGLE_APP_ID. The access token (scope
 * drive.file: only files the person picks or PaperLab creates) lives in
 * memory for this tab; nothing goes through PaperLab's servers.
 */

const CLIENT_ID = import.meta.env.PUBLIC_GOOGLE_CLIENT_ID ?? "";
const API_KEY = import.meta.env.PUBLIC_GOOGLE_API_KEY ?? "";
const APP_ID = import.meta.env.PUBLIC_GOOGLE_APP_ID ?? "";
const SCOPE = "https://www.googleapis.com/auth/drive.file";
const FOLDER_MIME = "application/vnd.google-apps.folder";
const CHUNK = 8 * 1024 * 1024;

/* Minimal typings for the Google scripts we load. */
interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}
interface PickerDoc {
  id: string;
  name?: string;
  mimeType?: string;
  sizeBytes?: number;
}
type GoogleNS = {
  accounts: { oauth2: { initTokenClient(o: object): { requestAccessToken(o?: object): void }; revoke(token: string, done?: () => void): void } };
  picker: {
    DocsView: new () => { setMimeTypes(m: string): unknown; setMode(m: unknown): unknown };
    DocsViewMode?: { LIST: unknown };
    PickerBuilder: new () => PickerBuilder;
    Action: { PICKED: string; CANCEL: string };
    Feature: { MULTISELECT_ENABLED: unknown };
  };
};
interface PickerBuilder {
  setOAuthToken(t: string): PickerBuilder;
  setDeveloperKey(k: string): PickerBuilder;
  setAppId(a: string): PickerBuilder;
  setCallback(cb: (d: { action: string; docs?: PickerDoc[] }) => void): PickerBuilder;
  addView(v: unknown): PickerBuilder;
  enableFeature(f: unknown): PickerBuilder;
  build(): { setVisible(v: boolean): void; dispose(): void };
}
declare global {
  interface Window {
    google?: GoogleNS;
    gapi?: { load(name: string, o: { callback: () => void; onerror: () => void }): void };
  }
}

export class DriveError extends Error {
  constructor(
    message: string,
    readonly status = 0,
  ) {
    super(message);
    this.name = "DriveError";
  }
}

export function driveAvailable(): boolean {
  return Boolean(CLIENT_ID && API_KEY && APP_ID) && typeof window !== "undefined";
}

const scripts = new Map<string, Promise<void>>();
function loadScript(src: string): Promise<void> {
  let p = scripts.get(src);
  if (!p) {
    p = new Promise<void>((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => {
        scripts.delete(src);
        s.remove();
        reject(new DriveError("Google Drive is unavailable right now."));
      };
      document.head.append(s);
    });
    scripts.set(src, p);
  }
  return p;
}

let token: { value: string; expires: number } | null = null;
let pendingToken: Promise<string> | null = null;

async function accessToken(): Promise<string> {
  if (token && token.expires > Date.now() + 30_000) return token.value;
  pendingToken ??= (async () => {
    await loadScript("https://accounts.google.com/gsi/client");
    const google = window.google;
    if (!google?.accounts?.oauth2) throw new DriveError("Google sign-in did not load.");
    return new Promise<string>((resolve, reject) => {
      const client = google.accounts.oauth2.initTokenClient({
        client_id: CLIENT_ID,
        scope: SCOPE,
        callback: (r: TokenResponse) => {
          if (r.error || !r.access_token) return reject(new DriveError(r.error_description || "Google Drive access was not granted."));
          token = { value: r.access_token, expires: Date.now() + (r.expires_in ?? 3600) * 1000 };
          resolve(r.access_token);
        },
        error_callback: (e: { message?: string }) => reject(new DriveError(e?.message || "Google Drive sign-in was cancelled.")),
      });
      client.requestAccessToken({ prompt: "" });
    });
  })().finally(() => (pendingToken = null));
  return pendingToken;
}

async function driveFetch(url: string, init: RequestInit = {}, retry = true): Promise<Response> {
  const t = await accessToken();
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${t}`);
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401 && retry) {
    token = null;
    return driveFetch(url, init, false);
  }
  if (!res.ok && res.status !== 308) throw new DriveError(`Google Drive answered ${res.status}.`, res.status);
  return res;
}

/** MIME types for the picker view, derived from an `accept` string. */
export function pickerMimeTypes(accept: string): string {
  const map: Record<string, string> = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".csv": "text/csv",
    ".html": "text/html",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
  };
  const types = new Set<string>();
  for (const a of accept.split(",").map((s) => s.trim().toLowerCase())) {
    if (map[a]) types.add(map[a]);
    else if (a.includes("/") && !a.endsWith("/*")) types.add(a);
    else if (a === "image/*") ["image/jpeg", "image/png", "image/webp", "image/gif", "image/tiff"].forEach((t) => types.add(t));
  }
  return [...types].join(",") || "application/pdf";
}

export async function pickFromDrive({ accept = ".pdf", multiple = false } = {}): Promise<File[]> {
  if (!driveAvailable()) return [];
  // Ask for consent first: a popup opened after scripts load may lose the click's user activation.
  const t = await accessToken();
  await loadScript("https://apis.google.com/js/api.js");
  await new Promise<void>((resolve, reject) => window.gapi!.load("picker", { callback: resolve, onerror: () => reject(new DriveError("Google Picker did not load.")) }));
  const g = window.google!;
  const docs = await new Promise<PickerDoc[]>((resolve, reject) => {
    const view = new g.picker.DocsView();
    view.setMimeTypes(pickerMimeTypes(accept));
    if (g.picker.DocsViewMode) view.setMode(g.picker.DocsViewMode.LIST);
    let picker: ReturnType<PickerBuilder["build"]> | undefined;
    const builder = new g.picker.PickerBuilder()
      .setOAuthToken(t)
      .setDeveloperKey(API_KEY)
      .setAppId(APP_ID)
      .addView(view)
      .setCallback((d) => {
        if (d.action === g.picker.Action.PICKED) {
          picker?.dispose();
          resolve(d.docs ?? []);
        } else if (d.action === g.picker.Action.CANCEL) {
          picker?.dispose();
          resolve([]);
        }
      });
    if (multiple) builder.enableFeature(g.picker.Feature.MULTISELECT_ENABLED);
    try {
      picker = builder.build();
      picker.setVisible(true);
    } catch (e) {
      reject(e);
    }
  });
  const files: File[] = [];
  for (const doc of docs) {
    const res = await driveFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(doc.id)}?alt=media`);
    files.push(new File([await res.blob()], doc.name || "document", { type: doc.mimeType || "application/octet-stream" }));
  }
  return files;
}

let folderId: Promise<string> | null = null;

async function paperLabFolder(): Promise<string> {
  folderId ??= (async () => {
    const q = `name='PaperLab' and mimeType='${FOLDER_MIME}' and trashed=false and 'root' in parents`;
    const found = (await (await driveFetch(`https://www.googleapis.com/drive/v3/files?${new URLSearchParams({ q, fields: "files(id)", spaces: "drive" })}`)).json()) as { files: { id: string }[] };
    if (found.files[0]) return found.files[0].id;
    const created = (await (
      await driveFetch("https://www.googleapis.com/drive/v3/files?fields=id", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "PaperLab", mimeType: FOLDER_MIME }),
      })
    ).json()) as { id: string };
    return created.id;
  })().catch((e) => {
    folderId = null;
    throw e;
  });
  return folderId;
}

/** Saves a result into a "PaperLab" folder with a resumable upload. Returns the file's web link. */
export async function saveToDrive(name: string, bytes: Uint8Array, type: string, onProgress?: (p: number) => void): Promise<string | undefined> {
  const parent = await paperLabFolder();
  const session = await driveFetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,webViewLink", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": type, "X-Upload-Content-Length": String(bytes.length) },
    body: JSON.stringify({ name, parents: [parent] }),
  });
  const location = session.headers.get("Location");
  if (!location) throw new DriveError("Google Drive did not start the upload.");
  for (let start = 0; start < bytes.length; start += CHUNK) {
    const end = Math.min(start + CHUNK, bytes.length);
    const res = await fetch(location, { method: "PUT", headers: { "Content-Range": `bytes ${start}-${end - 1}/${bytes.length}` }, body: bytes.slice(start, end) });
    if (res.status === 200 || res.status === 201) {
      onProgress?.(1);
      return ((await res.json()) as { webViewLink?: string }).webViewLink;
    }
    if (res.status !== 308) throw new DriveError(`Upload to Google Drive failed (${res.status}).`, res.status);
    onProgress?.(end / bytes.length);
  }
  throw new DriveError("Google Drive did not confirm the upload.");
}
