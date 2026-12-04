<script lang="ts">
  import { onMount, tick } from "svelte";
  import Dropzone from "./Dropzone.svelte";
  import Icon from "./Icon.svelte";
  import Modal from "./Modal.svelte";
  import RichText from "./RichText.svelte";
  import type { ChatTurn, DocIndex } from "~/engine/tools/ai";
  import { ToolError } from "~/engine/errors";
  import { download, readFile, takeHandOff, type Picked } from "~/lib/files";
  import { toast } from "~/lib/toast.svelte";

  interface Message extends ChatTurn {
    sources?: number[];
    local?: boolean;
    error?: boolean;
  }

  let file = $state<Picked | null>(null);
  let index = $state.raw<DocIndex | null>(null);
  let indexing = $state(false);
  let messages = $state<Message[]>([]);
  let question = $state("");
  let streaming = $state(false);
  let controller: AbortController | null = null;
  let log = $state<HTMLElement>();
  let askPassword = $state(false);
  let password = $state("");

  const STARTERS = ["Summarise this document in five bullet points.", "What are the key dates and deadlines?", "Who are the parties involved?", "What obligations or risks does it mention?"];

  onMount(async () => {
    const [carried] = await takeHandOff().catch(() => [] as Picked[]);
    if (carried) await open(carried);
  });

  async function onfiles([f]: File[]) {
    if (!f) return;
    try {
      await open(await readFile(f));
    } catch (e) {
      toast((e as Error).message, "danger");
    }
  }

  async function open(f: Picked, pw?: string) {
    file = f;
    messages = [];
    index = null;
    indexing = true;
    try {
      const { indexPdf } = await import("~/engine/tools/ai");
      index = await indexPdf(f, pw);
      if (!index.chunks.length) {
        toast("No text found. Run OCR PDF first if this is a scan.", "warning", 8000);
      }
    } catch (e) {
      if (e instanceof ToolError && (e.code === "password_required" || e.code === "password_wrong")) {
        password = "";
        askPassword = true;
      } else {
        toast((e as Error).message, "danger");
        file = null;
      }
    } finally {
      indexing = false;
    }
  }

  async function send(text = question) {
    const q = text.trim();
    if (!q || !index || streaming) return;
    question = "";
    const history: ChatTurn[] = messages.filter((m) => !m.error).map(({ role, content }) => ({ role, content }));
    messages.push({ role: "user", content: q });
    messages.push({ role: "assistant", content: "" });
    const reply = messages[messages.length - 1]!;
    streaming = true;
    controller = new AbortController();
    await scroll();
    const { ask, search } = await import("~/engine/tools/ai");
    try {
      for await (const part of ask(index, q, history, controller.signal)) {
        if (part.sources) reply.sources = part.sources;
        if (part.token) {
          reply.content += part.token;
          scroll();
        }
      }
      if (!reply.content.trim()) reply.content = "The model returned an empty answer. Try rephrasing the question.";
    } catch (e) {
      if (e instanceof ToolError && e.code === "cancelled") {
        reply.content ||= "Stopped.";
      } else if (e instanceof ToolError && e.code === "network" && !reply.content) {
        // AI unavailable: answer with the most relevant passages found locally.
        const hits = search(index, q, 3);
        reply.local = true;
        reply.sources = [...new Set(hits.map((h) => h.page))].sort((a, b) => a - b);
        reply.content = hits.length ? hits.map((h) => `- p. ${h.page}: ${h.text.slice(0, 420)}${h.text.length > 420 ? "…" : ""}`).join("\n") : "Nothing in the document matches that question.";
      } else {
        reply.error = true;
        reply.content = (e as Error).message;
      }
    } finally {
      streaming = false;
      controller = null;
      scroll();
    }
  }

  async function scroll() {
    await tick();
    log?.scrollTo({ top: log.scrollHeight, behavior: "smooth" });
  }

  function transcript() {
    const lines = [`# ${file?.name ?? "Document"} — PaperLab chat`, ""];
    for (const m of messages) {
      lines.push(`**${m.role === "user" ? "You" : "PaperLab"}:** ${m.content}`);
      if (m.sources?.length) lines.push(`_Pages: ${m.sources.join(", ")}_`);
      lines.push("");
    }
    download({ name: `${(file?.name ?? "chat").replace(/\.pdf$/i, "")}-chat.md`, type: "text/markdown", bytes: new TextEncoder().encode(lines.join("\n")) });
  }
</script>

<div class="chat">
  {#if !file}
    <Dropzone accept=".pdf,application/pdf" label="Choose a PDF" hint="Text is indexed on this device. Only the passages relevant to each question are sent to Workers AI." {onfiles} />
  {:else}
    <header class="chat__head">
      <Icon name="file" />
      <span class="chat__file" title={file.name}>{file.name}</span>
      {#if indexing}<span class="tag"><span class="tag__dot"></span>Indexing…</span>
      {:else if index}<span class="tag tag--success"><span class="tag__dot"></span>{index.chunks.length} passages · {index.pages} pages</span>{/if}
      <span class="chat__tools">
        {#if messages.length}<button class="btn btn--quiet btn--sm" type="button" onclick={transcript}><Icon name="download" size={16} /> Transcript</button>{/if}
        <button class="btn btn--quiet btn--sm" type="button" onclick={() => ((file = null), (index = null), (messages = []))}>Change file</button>
      </span>
    </header>

    <div class="chat__log" bind:this={log} aria-live="polite" aria-busy={streaming}>
      {#if !messages.length && index}
        <div class="starters">
          <span class="label">Try asking</span>
          {#each STARTERS as s}
            <button class="btn btn--sm starter" type="button" onclick={() => send(s)}>{s}</button>
          {/each}
        </div>
      {/if}
      {#each messages as m, i (i)}
        <article class={["msg", `msg--${m.role}`, m.error && "msg--error"]}>
          <span class="label">{m.role === "user" ? "You" : m.local ? "From the document (AI unavailable)" : "PaperLab"}</span>
          {#if m.role === "assistant" && !m.content && streaming}
            <span class="typing" aria-label="Thinking"><span></span><span></span><span></span></span>
          {:else}
            <RichText text={m.content} />
          {/if}
          {#if m.sources?.length}
            <p class="msg__sources">Pages {m.sources.join(", ")}</p>
          {/if}
        </article>
      {/each}
    </div>

    <form
      class="chat__form"
      onsubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <label class="visually-hidden" for="chat-q">Your question</label>
      <textarea
        id="chat-q"
        class="textarea"
        rows="2"
        placeholder={index ? "Ask about this document…" : "Indexing the document…"}
        disabled={!index}
        bind:value={question}
        onkeydown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            send();
          }
        }}
      ></textarea>
      {#if streaming}
        <button class="btn" type="button" onclick={() => controller?.abort()}>Stop</button>
      {:else}
        <button class="btn btn--primary" type="submit" disabled={!index || !question.trim()}><Icon name="arrow" /> Ask</button>
      {/if}
    </form>
  {/if}
</div>

<Modal bind:open={askPassword} title="Password needed">
  <form
    class="stack"
    style="--stack-gap: var(--space-4)"
    onsubmit={(e) => {
      e.preventDefault();
      askPassword = false;
      if (file) open(file, password);
    }}
  >
    <p>This PDF is protected. Its password is used only on this device.</p>
    <div class="field">
      <label class="field__label" for="chat-password">Password</label>
      <input class="input" id="chat-password" type="password" autocomplete="off" bind:value={password} />
    </div>
    <button class="btn btn--primary" type="submit" disabled={!password}>Unlock</button>
  </form>
</Modal>

<style>
  .chat {
    display: grid;
    gap: var(--space-4);
  }
  .chat__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
  }
  .chat__file {
    font-weight: var(--weight-semibold);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 22rem;
  }
  .chat__tools {
    margin-left: auto;
    display: flex;
    gap: var(--space-1);
  }
  .chat__log {
    display: grid;
    align-content: start;
    gap: var(--space-4);
    min-height: 18rem;
    max-height: 60vh;
    overflow: auto;
    padding: var(--space-4);
    border: var(--border-thin) solid var(--color-divider);
    background: var(--color-sunken);
  }
  .starters {
    display: grid;
    gap: var(--space-2);
    justify-items: start;
  }
  .starter {
    text-align: left;
  }
  .msg {
    display: grid;
    gap: var(--space-1-5);
    max-width: 46rem;
    padding: var(--space-3) var(--space-4);
    background: var(--color-surface);
    border: var(--border-thin) solid var(--color-border);
  }
  .msg--user {
    justify-self: end;
    background: var(--color-accent-tint);
    border-color: var(--color-accent);
  }
  .msg--error {
    border-color: var(--color-danger);
    background: var(--color-danger-tint);
  }
  .msg__sources {
    margin: 0;
    font: var(--label-font);
    color: var(--color-text-muted);
  }
  .chat__form {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: var(--space-2);
    align-items: end;
  }
  .typing {
    display: inline-flex;
    gap: var(--space-1);
    padding: var(--space-2) 0;
  }
  .typing span {
    width: 0.4rem;
    height: 0.4rem;
    border-radius: var(--radius-round);
    background: var(--color-text-muted);
    animation: pl-pulse 1s var(--ease-in-out) infinite;
  }
  .typing span:nth-child(2) {
    animation-delay: 0.15s;
  }
  .typing span:nth-child(3) {
    animation-delay: 0.3s;
  }
  @keyframes pl-pulse {
    50% {
      opacity: 0.25;
    }
  }
</style>
