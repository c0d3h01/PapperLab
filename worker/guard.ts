import type { Context, MiddlewareHandler } from "hono";

export type AppEnv = { Bindings: Env };

/** A JSON error body with a stable machine code and a human message. */
export function fail(c: Context<AppEnv>, status: 400 | 403 | 404 | 413 | 415 | 429 | 502 | 503, code: string, message: string) {
  return c.json({ error: { code, message } }, status);
}

/** Origins allowed to call the API: the site itself plus ALLOWED_ORIGINS. */
export function allowedOrigin(request: Request, configured: string): boolean {
  const origin = request.headers.get("Origin");
  // Same-origin GETs and non-browser clients may omit Origin. State-changing
  // requests from browsers always send it, so require a match for POST.
  if (!origin) return request.method === "GET" || request.method === "HEAD";
  const self = new URL(request.url).origin;
  if (origin === self) return true;
  return configured
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean)
    .includes(origin);
}

export const originGuard: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!allowedOrigin(c.req.raw, c.env.ALLOWED_ORIGINS ?? "")) {
    return fail(c, 403, "origin", "This API only accepts requests from the PaperLab site.");
  }
  const origin = c.req.header("Origin");
  if (origin) {
    c.header("Access-Control-Allow-Origin", origin);
    c.header("Vary", "Origin");
  }
  c.header("Cache-Control", "no-store");
  await next();
};

/** Per-client rate limiting with a Workers Rate Limiting binding. */
export function rateLimit(pick: (env: Env) => RateLimit, scope: string): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const ip = c.req.header("CF-Connecting-IP") ?? "unknown";
    const { success } = await pick(c.env).limit({ key: `${scope}:${ip}` });
    if (!success) {
      c.header("Retry-After", "60");
      return fail(c, 429, "rate_limited", "Too many requests. Wait a minute and try again.");
    }
    await next();
  };
}

/**
 * Reads a JSON body without trusting Content-Length: the stream is consumed
 * up to `maxBytes` and rejected beyond it, so an oversized body cannot
 * exhaust Worker memory.
 */
export async function readJSON(request: Request, maxBytes: number): Promise<unknown> {
  if (!request.headers.get("Content-Type")?.includes("application/json")) {
    throw new GuardError(415, "content_type", "Send JSON with Content-Type: application/json.");
  }
  const reader = request.body?.getReader();
  if (!reader) throw new GuardError(400, "empty", "The request body is empty.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new GuardError(413, "too_large", `The request is larger than ${Math.round(maxBytes / 1024)} KB.`);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new GuardError(400, "bad_json", "The request body is not valid JSON.");
  }
}

export class GuardError extends Error {
  constructor(
    readonly status: 400 | 413 | 415,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Narrowing helpers for untrusted JSON. */
export function str(value: unknown, max: number, fallback = ""): string {
  return typeof value === "string" ? value.slice(0, max) : fallback;
}

export function oneOf<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return typeof value === "string" && (options as readonly string[]).includes(value) ? (value as T) : fallback;
}

export function num(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

/**
 * Accepts only public http(s) URLs. Browser Run fetches from Cloudflare's
 * network, but we still refuse obvious internal targets and credentials.
 */
export function publicURL(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return null;
  if (/^(0|10|127)\.|^169\.254\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)) return null;
  if (host.includes(":") && (host === "::1" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80") || host === "::")) return null;
  if (/^\d+$/.test(host)) return null; // decimal-encoded IPv4
  return url;
}
