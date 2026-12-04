import { ToolError } from "./errors";

/*
 * Client for the PaperLab Worker API (same origin, /api/*). Only AI text
 * and web capture go over the network; files themselves never do.
 */

let base = "";

/** Tests and previews can point the client at another origin. */
export function setApiBase(url: string) {
  base = url.replace(/\/$/, "");
}

async function failure(res: Response): Promise<never> {
  let message = "";
  try {
    const body = (await res.json()) as { error?: { message?: string } };
    message = body.error?.message ?? "";
  } catch {
    // not JSON
  }
  if (res.status === 429) throw new ToolError("rate_limited", message || "Too many requests right now. Wait a minute and try again.");
  if (res.status === 413) throw new ToolError("too_large", message || "That is too much text for one request.");
  if (res.status === 404 || res.status === 501 || res.status === 503) {
    throw new ToolError("network", message || "This feature is not available on this deployment.");
  }
  throw new ToolError("network", message || `The service answered with an error (${res.status}).`);
}

export async function post(path: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${base}/api${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw new ToolError("cancelled", "Cancelled.");
    throw new ToolError("network", "Could not reach PaperLab's service. Check your connection.");
  }
  if (!res.ok) await failure(res);
  return res;
}

export async function postJSON<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  return (await (await post(path, body, signal)).json()) as T;
}

export interface Health {
  ok: boolean;
  features: { ai: boolean; urlCapture: boolean };
}

export async function health(signal?: AbortSignal): Promise<Health | null> {
  try {
    const res = await fetch(`${base}/api/health`, { signal, cache: "no-store" });
    return res.ok ? ((await res.json()) as Health) : null;
  } catch {
    return null;
  }
}

/** Reads a Workers AI server-sent event stream, yielding text tokens. */
export async function* sseTokens(res: Response): AsyncGenerator<string> {
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") return;
      try {
        const json = JSON.parse(data) as { response?: string; choices?: { delta?: { content?: string } }[] };
        const token = json.response ?? json.choices?.[0]?.delta?.content ?? "";
        if (token) yield token;
      } catch {
        // keep-alive or partial line
      }
    }
  }
}
