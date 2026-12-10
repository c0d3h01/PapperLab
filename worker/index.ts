import { Hono } from "hono";
import { version } from "../package.json";
import { LIMITS, chatMessages, chatStream, summarize, translate } from "./ai";
import { type AppEnv, GuardError, fail, num, oneOf, originGuard, publicURL, rateLimit, readJSON, str } from "./guard";
import { handleMcp } from "./mcp";
import { handleV1 } from "./v1";

// Tools' only server code. Static pages and every operation on the site
// are handled by the browser; this Worker runs a language model, renders
// remote web pages, and serves the public tool surfaces for programs:
// the MCP server at /mcp and the HTTP API at /api/v1 (see hosted.ts).

const app = new Hono<AppEnv>().basePath("/api");

app.use("*", originGuard);

app.options("*", (c) => {
  c.header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  c.header("Access-Control-Allow-Headers", "Content-Type");
  c.header("Access-Control-Max-Age", "86400");
  return c.body(null, 204);
});

app.get("/health", (c) =>
  c.json({
    ok: true,
    service: "tools",
    version,
    features: {
      ai: Boolean(c.env.AI),
      urlCapture: Boolean(c.env.BROWSER),
      mcp: "/mcp",
      api: "/api/v1",
    },
  }),
);

app.post("/ai/summarize", rateLimit((e) => e.AI_LIMITER, "ai"), async (c) => {
  const body = (await readJSON(c.req.raw, 256 * 1024)) as Record<string, unknown>;
  const text = str(body.text, LIMITS.summaryChars).trim();
  if (text.length < 40) return fail(c, 400, "too_short", "There is not enough text to summarise.");
  const summary = await summarize(c.env, {
    text,
    length: oneOf(body.length, ["short", "medium", "long"] as const, "medium"),
    style: oneOf(body.style, ["paragraphs", "bullets"] as const, "paragraphs"),
    language: str(body.language, 8, "auto"),
  });
  if (!summary) return fail(c, 502, "empty", "The model returned an empty summary. Try again.");
  return c.json({ summary });
});

app.post("/ai/chat", rateLimit((e) => e.AI_LIMITER, "ai"), async (c) => {
  const body = (await readJSON(c.req.raw, 128 * 1024)) as Record<string, unknown>;
  const question = str(body.question, LIMITS.questionChars).trim();
  if (!question) return fail(c, 400, "question", "Ask a question.");
  const passages = (Array.isArray(body.passages) ? body.passages : [])
    .slice(0, LIMITS.passages)
    .map((p) => {
      const r = (p ?? {}) as Record<string, unknown>;
      return { page: Math.trunc(num(r.page, 1, 100_000, 1)), text: str(r.text, LIMITS.passageChars) };
    })
    .filter((p) => p.text.trim());
  if (!passages.length) return fail(c, 400, "passages", "No document excerpts were sent with the question.");
  const history = (Array.isArray(body.history) ? body.history : [])
    .slice(-LIMITS.historyTurns)
    .map((m) => {
      const r = (m ?? {}) as Record<string, unknown>;
      return { role: oneOf(r.role, ["user", "assistant"] as const, "user"), content: str(r.content, LIMITS.historyChars) };
    });
  const stream = await chatStream(c.env, chatMessages({ question, passages, history }));
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      ...(c.res.headers.get("Access-Control-Allow-Origin")
        ? { "Access-Control-Allow-Origin": c.res.headers.get("Access-Control-Allow-Origin")!, Vary: "Origin" }
        : {}),
    },
  });
});

app.post("/ai/translate", rateLimit((e) => e.AI_LIMITER, "ai"), async (c) => {
  const body = (await readJSON(c.req.raw, 96 * 1024)) as Record<string, unknown>;
  const segments = (Array.isArray(body.segments) ? body.segments : [])
    .slice(0, LIMITS.segments)
    .map((s) => str(s, LIMITS.segmentChars));
  const total = segments.reduce((n, s) => n + s.length, 0);
  if (!segments.length) return fail(c, 400, "segments", "Nothing to translate.");
  if (total > LIMITS.batchChars) return fail(c, 413, "too_large", "Send at most 8,000 characters per request.");
  const target = str(body.target, 8);
  if (!target) return fail(c, 400, "target", "Choose a target language.");
  const translations = await translate(c.env, { segments, source: str(body.source, 8, "auto"), target });
  return c.json({ translations });
});

app.post("/render/pdf", rateLimit((e) => e.RENDER_LIMITER, "render"), async (c) => {
  const body = (await readJSON(c.req.raw, 4 * 1024 * 1024)) as Record<string, unknown>;
  const rawURL = str(body.url, 2048).trim();
  const html = str(body.html, 4 * 1024 * 1024);
  if (!rawURL && !html) return fail(c, 400, "input", "Provide a web address or an HTML document.");
  let target: { url: string } | { html: string };
  if (rawURL) {
    const url = publicURL(rawURL);
    if (!url) return fail(c, 400, "url", "Use a public http:// or https:// address.");
    target = { url: url.toString() };
  } else {
    target = { html };
  }
  const margin = `${num(body.margin, 0, 50, 12)}mm`;
  const response = await c.env.BROWSER.quickAction("pdf", {
    ...target,
    gotoOptions: { waitUntil: "networkidle2", timeout: 30_000 },
    pdfOptions: {
      format: oneOf(body.paper, ["a4", "letter", "a3", "a5"] as const, "a4"),
      landscape: body.landscape === true,
      printBackground: body.background !== false,
      scale: num(body.scale, 0.5, 2, 1),
      margin: { top: margin, right: margin, bottom: margin, left: margin },
      outline: true,
      tagged: true,
    },
  });
  if (!response.ok) {
    return fail(c, 502, "render_failed", "The page could not be rendered. Check that it is public and loads in a browser.");
  }
  return new Response(response.body, {
    headers: {
      "Content-Type": "application/pdf",
      "Cache-Control": "no-store",
      ...(c.res.headers.get("Access-Control-Allow-Origin")
        ? { "Access-Control-Allow-Origin": c.res.headers.get("Access-Control-Allow-Origin")!, Vary: "Origin" }
        : {}),
    },
  });
});

app.notFound((c) => fail(c, 404, "not_found", "No such API route."));

app.onError((error, c) => {
  if (error instanceof GuardError) return fail(c, error.status, error.code, error.message);
  console.error(JSON.stringify({ level: "error", path: c.req.path, message: error.message }));
  return fail(c, 503, "unavailable", "The service is busy. Try again shortly.");
});

export default {
  fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === "/mcp" || pathname === "/mcp/") return handleMcp(request, env);
    if (pathname === "/api/v1" || pathname.startsWith("/api/v1/")) return handleV1(request, env);
    return app.fetch(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
