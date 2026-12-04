// Workers AI prompts. The browser does all PDF work and sends only the text
// these prompts need; nothing here sees a file.

export const LANGUAGE_NAMES: Record<string, string> = {
  en: "English", es: "Spanish", fr: "French", de: "German", pt: "Portuguese", it: "Italian",
  nl: "Dutch", hi: "Hindi", mr: "Marathi", ja: "Japanese", ko: "Korean", zh: "Chinese (Simplified)",
  ar: "Arabic", ru: "Russian", tr: "Turkish",
};

export const LIMITS = {
  summaryChars: 48_000,
  questionChars: 2_000,
  passages: 12,
  passageChars: 2_400,
  historyTurns: 6,
  historyChars: 2_000,
  segments: 24,
  segmentChars: 4_000,
  batchChars: 8_000,
} as const;

type Message = { role: "system" | "user" | "assistant"; content: string };

function model(env: Env): keyof AiModels {
  return (env.AI_MODEL || "@cf/meta/llama-3.3-70b-instruct-fp8-fast") as keyof AiModels;
}

/** Pulls text out of the response shapes Workers AI text models return. */
export function responseText(result: unknown): string {
  if (typeof result === "string") return result;
  if (result && typeof result === "object") {
    const r = result as Record<string, unknown>;
    if (typeof r.response === "string") return r.response;
    if (r.response && typeof r.response === "object") return JSON.stringify(r.response);
    const choices = r.choices as Array<{ message?: { content?: unknown } }> | undefined;
    const content = choices?.[0]?.message?.content;
    if (typeof content === "string") return content;
  }
  return "";
}

async function complete(env: Env, messages: Message[], maxTokens: number, extra: Record<string, unknown> = {}) {
  const result = await env.AI.run(model(env), { messages, max_tokens: maxTokens, temperature: 0.2, ...extra } as never);
  return responseText(result);
}

export async function summarize(
  env: Env,
  input: { text: string; length: "short" | "medium" | "long"; style: "paragraphs" | "bullets"; language: string },
) {
  const words = { short: "about 80 words", medium: "about 200 words", long: "about 450 words" }[input.length];
  const shape =
    input.style === "bullets"
      ? "Write it as a list of bullet points, one per line, each starting with '- '."
      : "Write it as short paragraphs separated by a blank line.";
  const language =
    input.language && input.language !== "auto"
      ? `Write the summary in ${LANGUAGE_NAMES[input.language] ?? input.language}.`
      : "Write the summary in the same language as the document.";
  const messages: Message[] = [
    {
      role: "system",
      content:
        "You summarise documents faithfully. Use only facts stated in the document. Keep names, numbers and dates exact. Do not add a preamble, a title, or commentary about the task.",
    },
    {
      role: "user",
      content: `Summarise the document below in ${words}. ${shape} ${language}\n\n<document>\n${input.text}\n</document>`,
    },
  ];
  const maxTokens = { short: 300, medium: 700, long: 1400 }[input.length];
  return (await complete(env, messages, maxTokens)).trim();
}

export function chatMessages(input: {
  question: string;
  passages: { page: number; text: string }[];
  history: { role: "user" | "assistant"; content: string }[];
}): Message[] {
  const context = input.passages.map((p) => `[page ${p.page}]\n${p.text}`).join("\n\n");
  return [
    {
      role: "system",
      content:
        "You answer questions about a document using only the excerpts provided. Cite the pages you rely on inline as (p. N). If the excerpts do not contain the answer, say so plainly and suggest what to look for instead. Be concise. Answer in the language of the question.",
    },
    ...input.history,
    { role: "user", content: `Excerpts:\n${context}\n\nQuestion: ${input.question}` },
  ];
}

/** Streams a chat answer as server-sent events from Workers AI. */
export async function chatStream(env: Env, messages: Message[]): Promise<ReadableStream> {
  const stream = await env.AI.run(model(env), { messages, max_tokens: 900, temperature: 0.2, stream: true } as never);
  if (!(stream instanceof ReadableStream)) {
    throw new Error("The model did not return a stream.");
  }
  return stream;
}

const TRANSLATION_SCHEMA = {
  type: "object",
  properties: { translations: { type: "array", items: { type: "string" } } },
  required: ["translations"],
};

function parseTranslations(raw: string): string[] | null {
  try {
    const parsed = JSON.parse(raw) as { translations?: unknown };
    if (Array.isArray(parsed.translations) && parsed.translations.every((t) => typeof t === "string")) {
      return parsed.translations as string[];
    }
  } catch {
    // fall through
  }
  return null;
}

export async function translate(env: Env, input: { segments: string[]; source: string; target: string }) {
  const target = LANGUAGE_NAMES[input.target] ?? input.target;
  const source = input.source !== "auto" ? ` from ${LANGUAGE_NAMES[input.source] ?? input.source}` : "";
  const system = `You are a professional translator. Translate each input string${source} into ${target}. Preserve meaning, numbers, names, line breaks and list markers. Do not add explanations. Return JSON {"translations": [...]} with exactly one output string per input string, in the same order.`;
  const run = async (segments: string[]) =>
    complete(
      env,
      [
        { role: "system", content: system },
        { role: "user", content: JSON.stringify({ strings: segments }) },
      ],
      3500,
      { response_format: { type: "json_schema", json_schema: TRANSLATION_SCHEMA } },
    );

  const batch = parseTranslations(await run(input.segments));
  if (batch && batch.length === input.segments.length) return batch;

  // The model merged or split strings. Translate them one by one so the
  // output still lines up with the source segments.
  const out: string[] = [];
  for (const segment of input.segments) {
    const single = parseTranslations(await run([segment]));
    out.push(single?.[0] ?? segment);
  }
  return out;
}
