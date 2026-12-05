<script lang="ts">
  import { onMount, untrack } from "svelte";
  import type { PDFDocumentProxy } from "pdfjs-dist";
  import Dropzone from "../Dropzone.svelte";
  import Field from "../Field.svelte";
  import Icon from "../Icon.svelte";
  import Modal from "../Modal.svelte";
  import Results from "../Results.svelte";
  import MarkLayer from "./MarkLayer.svelte";
  import Organizer, { type Slot } from "./Organizer.svelte";
  import PageView from "./PageView.svelte";
  import SignaturePad from "./SignaturePad.svelte";
  import { DEFAULT_STYLE, MODE_TOOLS, TOOL_ICON, TOOL_LABEL, bounds, clamp, imageDataUrl, isBox, toEngine, translate, uid, type DrawTool, type PageInfo, type StudioMode, type Style, type UIMark } from "./model";
  import { defaultOptions, fieldVisible, getTool } from "~/catalog/tools";
  import { runTool } from "~/engine/client";
  import { ToolError } from "~/engine/errors";
  import type { Progress, ToolResult } from "~/engine/types";
  import { readFile, takeHandOff, type Picked } from "~/lib/files";
  import { toast } from "~/lib/toast.svelte";

  let { mode: initialMode = "edit", fixed = false }: { mode?: StudioMode; fixed?: boolean } = $props();

  const MODES: { id: StudioMode; label: string; icon: string; tool: string }[] = [
    { id: "edit", label: "Edit", icon: "edit", tool: "edit" },
    { id: "sign", label: "Sign", icon: "sign", tool: "sign" },
    { id: "organize", label: "Organize", icon: "organize", tool: "organize" },
    { id: "redact", label: "Redact", icon: "redact", tool: "redact" },
    { id: "crop", label: "Crop", icon: "crop", tool: "crop" },
  ];

  let mode = $state<StudioMode>(untrack(() => initialMode));
  let file = $state<Picked | null>(null);
  let pdf = $state.raw<PDFDocumentProxy | null>(null);
  let closePdf: (() => Promise<void>) | null = null;
  let pages = $state.raw<PageInfo[]>([]);
  let loading = $state(false);
  let password = $state("");

  let marks = $state<UIMark[]>([]);
  let order = $state<Slot[]>([]);
  let selected = $state<string | null>(null);
  let tool = $state<DrawTool>("select");
  let style = $state<Style>({ ...DEFAULT_STYLE });
  let zoom = $state(1);
  let deskWidth = $state(800);

  let signature = $state<{ src: string; aspect: number } | null>(null);
  let placing = $state<{ src: string; aspect: number; kind: "image" | "signature" } | null>(null);
  let showPad = $state(false);
  let imageInput: HTMLInputElement;

  let signValues = $state({ signer: "", reason: "", certificate: true });
  const redactTool = getTool("redact");
  let redactValues = $state<Record<string, unknown>>(defaultOptions(redactTool));

  let past: string[] = [];
  let future: string[] = [];
  let canUndo = $state(false);
  let canRedo = $state(false);

  let running = $state(false);
  let progress = $state<Progress | null>(null);
  let result = $state<ToolResult | null>(null);
  let askPassword = $state(false);
  let passwordDraft = $state("");

  const maxWidth = $derived(Math.max(1, ...pages.map((p) => p.width)));
  const scale = $derived(Math.min(2.4, Math.max(0.1, ((deskWidth - 48) / maxWidth) * zoom)));
  const tools = $derived(MODE_TOOLS[mode]);
  const visibleMarks = $derived(
    marks.filter((m) => (mode === "redact" ? m.type === "redact" : mode === "crop" ? m.type === "crop" : m.type !== "redact" && m.type !== "crop")),
  );
  const current = $derived(marks.find((m) => m.id === selected) ?? null);
  const exportCount = $derived(mode === "organize" ? order.length : visibleMarks.length);

  onMount(() => {
    if (!fixed) {
      const m = new URLSearchParams(location.search).get("mode") as StudioMode | null;
      if (m && MODES.some((x) => x.id === m)) mode = m;
    }
    takeHandOff()
      .then(([f]) => f && open(f))
      .catch(() => {});
    return () => void closePdf?.();
  });

  $effect(() => {
    // Each mode starts on its most useful tool.
    const m = mode;
    untrack(() => {
      tool = m === "crop" ? "crop" : m === "redact" ? "redact" : "select";
      selected = null;
      placing = null;
    });
  });

  $effect(() => {
    // Empty text boxes disappear when they lose the selection.
    const sel = selected;
    untrack(() => {
      if (marks.some((m) => m.type === "text" && !m.text.trim() && m.id !== sel)) marks = marks.filter((m) => !(m.type === "text" && !m.text.trim() && m.id !== sel));
    });
  });

  function setMode(m: StudioMode) {
    mode = m;
    if (!fixed) history.replaceState(null, "", `?mode=${m}`);
  }

  async function onfiles([f]: File[]) {
    if (!f) return;
    try {
      await open(await readFile(f));
    } catch (e) {
      toast((e as Error).message, "danger");
    }
  }

  async function open(f: Picked, pw = "") {
    await closePdf?.();
    closePdf = null;
    pdf = null;
    file = f;
    loading = true;
    result = null;
    try {
      const { openPdfjs } = await import("~/engine/pdf/pdfjs");
      const opened = await openPdfjs(f, pw || undefined);
      const infos: PageInfo[] = [];
      for (let i = 1; i <= opened.doc.numPages; i++) {
        const page = await opened.doc.getPage(i);
        const vp = page.getViewport({ scale: 1 });
        infos.push({ width: vp.width, height: vp.height });
      }
      password = pw;
      pages = infos;
      pdf = opened.doc;
      closePdf = opened.close;
      marks = [];
      order = infos.map((_, i) => ({ key: uid(), source: i, rotate: 0 }));
      past = [];
      future = [];
      canUndo = canRedo = false;
    } catch (e) {
      if (e instanceof ToolError && (e.code === "password_required" || e.code === "password_wrong")) {
        passwordDraft = "";
        askPassword = true;
      } else {
        toast((e as Error).message, "danger");
        file = null;
      }
    } finally {
      loading = false;
    }
  }

  /* -------------------------------------------------------------- history */

  const snapshot = () => JSON.stringify({ marks: $state.snapshot(marks), order: $state.snapshot(order) });
  function begin() {
    past.push(snapshot());
    if (past.length > 150) past.shift();
    future = [];
    canUndo = true;
    canRedo = false;
  }
  function restore(s: string) {
    const v = JSON.parse(s) as { marks: UIMark[]; order: Slot[] };
    marks = v.marks;
    order = v.order;
    if (selected && !marks.some((m) => m.id === selected)) selected = null;
  }
  function undo() {
    const s = past.pop();
    if (!s) return;
    future.push(snapshot());
    restore(s);
    canUndo = past.length > 0;
    canRedo = true;
  }
  function redo() {
    const s = future.pop();
    if (!s) return;
    past.push(snapshot());
    restore(s);
    canUndo = true;
    canRedo = future.length > 0;
  }

  /* ---------------------------------------------------------------- marks */

  function create(m: UIMark): UIMark {
    if (m.type === "crop") marks = marks.filter((x) => !(x.type === "crop" && x.page === m.page));
    marks.push(m);
    if (m.type === "text" || m.type === "image" || m.type === "signature") {
      tool = "select";
      placing = null;
    }
    return marks[marks.length - 1]!;
  }
  function remove(id: string) {
    marks = marks.filter((m) => m.id !== id);
    if (selected === id) selected = null;
  }
  function deleteSelected() {
    if (!selected) return;
    begin();
    remove(selected);
  }
  function duplicateSelected() {
    if (!current) return;
    begin();
    const copy = { ...$state.snapshot(current), id: uid() } as UIMark;
    translate(copy, 0.02, 0.02);
    marks.push(copy);
    selected = copy.id;
  }
  function cropAllPages() {
    const c = current && current.type === "crop" ? current : marks.find((m) => m.type === "crop");
    if (!c || !isBox(c)) return;
    begin();
    marks = [...marks.filter((m) => m.type !== "crop"), ...pages.map((_, page) => ({ ...$state.snapshot(c), id: uid(), page }) as UIMark)];
    toast(`Crop area applied to all ${pages.length} pages.`, "success");
  }

  /** Applies an inspector change to the selected mark and remembers it as the default. */
  function setStyle<K extends keyof Style>(key: K, value: Style[K]) {
    style[key] = value;
    const m = current;
    if (!m) return;
    begin();
    const t = m as Record<string, unknown>;
    if (key === "color") {
      if ("stroke" in t || m.type === "rect" || m.type === "ellipse") t.stroke = value;
      else t.color = value;
    } else if (key === "highlight" && m.type === "highlight") t.color = value;
    else if (key === "strokeWidth") {
      if (m.type === "rect" || m.type === "ellipse") t.strokeWidth = value;
      else if ("width" in t && !isBox(m)) t.width = value;
    } else if (key in t) t[key] = value;
  }

  function pickTool(t: DrawTool) {
    selected = null;
    if (t === "image") {
      imageInput.click();
      return;
    }
    if (t === "signature") {
      if (!signature) {
        showPad = true;
        return;
      }
      placing = { ...signature, kind: "signature" };
    } else placing = null;
    tool = t;
  }

  async function chooseImage(e: Event & { currentTarget: HTMLInputElement }) {
    const f = e.currentTarget.files?.[0];
    e.currentTarget.value = "";
    if (!f) return;
    try {
      const img = await imageDataUrl(f);
      placing = { src: img.src, aspect: img.height / img.width, kind: "image" };
      tool = "image";
      toast("Click a page to place the image.", "neutral", 3000);
    } catch {
      toast("That image could not be read.", "danger");
    }
  }

  function saveSignature(sig: { src: string; aspect: number }) {
    signature = sig;
    showPad = false;
    placing = { ...sig, kind: "signature" };
    tool = "signature";
    toast("Click where the signature should go.", "neutral", 3000);
  }

  function onkey(e: KeyboardEvent) {
    if (!pdf || result) return;
    const target = e.target as HTMLElement;
    const typing = target.closest("input, textarea, select, [contenteditable]");
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === "z" && !typing) {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if (mod && e.key.toLowerCase() === "y" && !typing) {
      e.preventDefault();
      redo();
      return;
    }
    if (e.key === "Escape") {
      if (typing) (target as HTMLElement).blur();
      selected = null;
      placing = null;
      if (tools.includes("select")) tool = "select";
      return;
    }
    if (typing || !current) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      deleteSelected();
    } else if (e.key.startsWith("Arrow")) {
      e.preventDefault();
      const info = pages[current.page]!;
      const step = e.shiftKey ? 10 : 1;
      const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
      const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
      begin();
      translate(current, dx / info.width, dy / info.height);
    }
  }

  /* --------------------------------------------------------------- export */

  async function exportPdf() {
    if (!file || running) return;
    const plain = $state.snapshot(marks) as UIMark[];
    let toolId: string = mode;
    let options: Record<string, unknown> = { password };
    if (mode === "edit") options.marks = toEngine(plain);
    else if (mode === "sign") options = { ...options, ...$state.snapshot(signValues), marks: toEngine(plain) };
    else if (mode === "organize") options.order = $state.snapshot(order).map(({ source, rotate }) => ({ source, rotate }));
    else if (mode === "redact") {
      options = { ...$state.snapshot(redactValues), ...options, boxes: plain.filter((m) => m.type === "redact").map((m) => ({ page: m.page, ...bounds(m) })) };
    } else if (mode === "crop") {
      const crops = plain.filter((m) => m.type === "crop");
      if (!crops.length) {
        toast("Draw a crop area on at least one page.", "warning");
        return;
      }
      options.boxes = Object.fromEntries(crops.map((m) => [m.page, bounds(m)]));
      toolId = "crop";
    }
    running = true;
    progress = { label: "Preparing" };
    try {
      result = await runTool(toolId, [$state.snapshot(file) as Picked], options, { onProgress: (p) => (progress = p) });
    } catch (e) {
      toast((e as Error).message, "danger", 8000);
    } finally {
      running = false;
      progress = null;
    }
  }

  const relevantFields = $derived(redactTool.fields.filter((f) => f.key !== "password" && fieldVisible(f, redactValues)));
  const markLabel = (m: UIMark) => (m.type === "text" ? `“${m.text.slice(0, 24) || "…"}”` : TOOL_LABEL[m.type as DrawTool] ?? m.type);
</script>

<svelte:window onkeydown={onkey} />

<div class="studio">
  {#if !fixed}
    <div class="modes segmented" role="tablist" aria-label="Studio mode">
      {#each MODES as m}
        <label class="segmented__option"><input type="radio" name="studio-mode" checked={mode === m.id} onchange={() => setMode(m.id)} /><span><Icon name={m.icon} size={16} /> {m.label}</span></label>
      {/each}
    </div>
  {/if}

  {#if result}
    <div class="panel">
      <Results {result} toolId={MODES.find((m) => m.id === mode)!.tool} onreset={() => (result = null)} resetLabel="Back to the Studio" />
    </div>
  {:else if !file || (!pdf && !loading)}
    <div class="panel">
      <Dropzone accept=".pdf,application/pdf" label="Open a PDF" hint="Pages render in this tab with pdf.js. Nothing is uploaded." {onfiles} />
    </div>
  {:else if loading || !pdf}
    <div class="panel loading" aria-live="polite"><span class="progress progress--indeterminate"><span class="progress__bar"></span></span> Opening {file.name}…</div>
  {:else}
    <div class="toolbar" role="toolbar" aria-label="Studio tools">
      <div class="toolbar__group">
        {#each tools as t}
          <button class={["btn btn--icon btn--sm", tool === t && "is-active"]} type="button" aria-pressed={tool === t} title={TOOL_LABEL[t]} aria-label={TOOL_LABEL[t]} onclick={() => pickTool(t)}>
            <Icon name={TOOL_ICON[t]} size={18} />
          </button>
        {/each}
      </div>
      <div class="toolbar__group">
        <button class="btn btn--quiet btn--icon btn--sm" type="button" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!canUndo} onclick={undo}><Icon name="undo" size={18} /></button>
        <button class="btn btn--quiet btn--icon btn--sm" type="button" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onclick={redo}><Icon name="redo" size={18} /></button>
      </div>
      {#if mode !== "organize"}
        <div class="toolbar__group">
          <button class="btn btn--quiet btn--icon btn--sm" type="button" aria-label="Zoom out" disabled={zoom <= 0.4} onclick={() => (zoom = Math.max(0.4, +(zoom - 0.2).toFixed(2)))}>−</button>
          <button class="btn btn--quiet btn--sm mono" type="button" title="Fit width" onclick={() => (zoom = 1)}>{Math.round(zoom * 100)}%</button>
          <button class="btn btn--quiet btn--icon btn--sm" type="button" aria-label="Zoom in" disabled={zoom >= 3} onclick={() => (zoom = Math.min(3, +(zoom + 0.2).toFixed(2)))}><Icon name="plus" size={18} /></button>
        </div>
      {/if}
      <span class="toolbar__file" title={file.name}>{file.name} · {pages.length} p.</span>
      <button class="btn btn--quiet btn--sm" type="button" onclick={() => ((file = null), (pdf = null))}>Close</button>
      <button class="btn btn--primary btn--sm" type="button" onclick={exportPdf} aria-busy={running} disabled={running || (mode !== "organize" && mode !== "redact" && exportCount === 0)}>
        <Icon name="download" size={16} /> {running ? (progress?.label ?? "Working") : "Export PDF"}
      </button>
    </div>

    <div class="studio__body">
      {#if mode === "organize"}
        <div class="desk desk--grid">
          <Organizer {pdf} {pages} bind:order onbegin={begin} />
        </div>
      {:else}
        <div class="desk" bind:clientWidth={deskWidth}>
          {#each pages as info, i}
            <div class="desk__page">
              <PageView {pdf} index={i} width={info.width * scale} aspect={info.height / info.width}>
                <MarkLayer
                  page={i}
                  {info}
                  {scale}
                  marks={visibleMarks.filter((m) => m.page === i)}
                  {tool}
                  {style}
                  bind:selected
                  {placing}
                  onbegin={begin}
                  oncreate={create}
                  onremove={remove}
                />
              </PageView>
              <span class="desk__number mono">{i + 1} / {pages.length}</span>
            </div>
          {/each}
        </div>
      {/if}

      <aside class="inspector stack" style="--stack-gap: var(--space-5)" aria-label="Properties">
        {#if mode === "organize"}
          <div class="stack" style="--stack-gap: var(--space-2)">
            <span class="label">Organize</span>
            <p class="muted">Drag pages to reorder, or use the buttons under each page. Removed pages are left out of the export; nothing changes in the original file.</p>
            <button class="btn btn--sm" type="button" onclick={() => (begin(), (order = pages.map((_, i) => ({ key: uid(), source: i, rotate: 0 }))))}>Reset order</button>
            <button class="btn btn--sm" type="button" onclick={() => (begin(), (order = [...order].reverse()))}>Reverse order</button>
          </div>
        {:else if mode === "crop"}
          <div class="stack" style="--stack-gap: var(--space-2)">
            <span class="label">Crop</span>
            <p class="muted">Drag on a page to mark the area to keep. Content outside stays in the file but is hidden by the crop box.</p>
            <button class="btn btn--sm" type="button" disabled={!marks.some((m) => m.type === "crop")} onclick={cropAllPages}>Apply this crop to every page</button>
          </div>
        {:else if mode === "redact"}
          <div class="stack" style="--stack-gap: var(--space-3)">
            <span class="label">Redact</span>
            <p class="muted">Draw black boxes over anything to remove, and/or search for words and patterns below. Affected pages are rebuilt as images, so the text underneath is gone for good.</p>
            <div class="fields">
              {#each relevantFields as field (field.key)}
                <Field {field} bind:value={redactValues[field.key]} idPrefix="studio-redact" />
              {/each}
            </div>
          </div>
        {:else if mode === "sign"}
          <div class="stack" style="--stack-gap: var(--space-3)">
            <span class="label">Signature</span>
            {#if signature}
              <img class="sig-preview" src={signature.src} alt="Your signature" />
              <div class="row">
                <button class="btn btn--sm btn--primary" type="button" onclick={() => pickTool("signature")}>Place signature</button>
                <button class="btn btn--sm" type="button" onclick={() => (showPad = true)}>Change</button>
              </div>
            {:else}
              <button class="btn btn--primary" type="button" onclick={() => (showPad = true)}><Icon name="sign" size={18} /> Create your signature</button>
            {/if}
            <div class="field"><label class="field__label" for="sign-signer">Signer name</label><input class="input" id="sign-signer" bind:value={signValues.signer} autocomplete="name" /></div>
            <div class="field"><label class="field__label" for="sign-reason">Reason (optional)</label><input class="input" id="sign-reason" bind:value={signValues.reason} placeholder="Approved" /></div>
            <label class="switch"><input class="switch__input" type="checkbox" role="switch" bind:checked={signValues.certificate} /><span class="switch__text"><span>Add a certificate page</span><span class="field__help">Signer, time and the original's SHA-256 fingerprint.</span></span></label>
          </div>
        {/if}

        {#if (mode === "edit" || mode === "sign") && !["image", "signature"].includes(current?.type ?? tool)}
          {@const t = current?.type ?? tool}
          <div class="stack" style="--stack-gap: var(--space-3)">
            <span class="label">{current ? `Selected: ${TOOL_LABEL[current.type as DrawTool] ?? current.type}` : TOOL_LABEL[tool]}</span>
            {#if t === "text"}
              {@const m = current?.type === "text" ? current : null}
              <div class="row">
                <select class="select" aria-label="Font" value={m?.font ?? style.font} onchange={(e) => setStyle("font", e.currentTarget.value as Style["font"])}>
                  <option value="sans">Sans</option><option value="serif">Serif</option><option value="mono">Mono</option>
                </select>
                <input class="input size" type="number" min="4" max="144" aria-label="Font size" value={m?.size ?? style.size} onchange={(e) => setStyle("size", clamp(e.currentTarget.valueAsNumber || 12, 4, 144))} />
              </div>
              <div class="row">
                <button class={["btn btn--sm btn--icon", (m?.bold ?? style.bold) && "is-active"]} type="button" aria-pressed={m?.bold ?? style.bold} aria-label="Bold" onclick={() => setStyle("bold", !(m?.bold ?? style.bold))}><b>B</b></button>
                <button class={["btn btn--sm btn--icon", (m?.italic ?? style.italic) && "is-active"]} type="button" aria-pressed={m?.italic ?? style.italic} aria-label="Italic" onclick={() => setStyle("italic", !(m?.italic ?? style.italic))}><i>I</i></button>
                <input class="input swatch" type="color" aria-label="Text colour" value={m?.color ?? style.color} onchange={(e) => setStyle("color", e.currentTarget.value)} />
              </div>
            {:else if t === "rect" || t === "ellipse" || t === "line" || t === "arrow" || t === "ink"}
              <div class="row">
                <input class="input swatch" type="color" aria-label="Stroke colour" value={style.color} onchange={(e) => setStyle("color", e.currentTarget.value)} />
                <label class="inline">Width <input class="input size" type="number" min="0.5" max="24" step="0.5" value={style.strokeWidth} onchange={(e) => setStyle("strokeWidth", clamp(e.currentTarget.valueAsNumber || 1, 0.5, 24))} /></label>
              </div>
              {#if t === "rect" || t === "ellipse"}
                <label class="switch"><input class="switch__input" type="checkbox" role="switch" checked={style.fill !== null} onchange={(e) => setStyle("fill", e.currentTarget.checked ? style.color : null)} /><span class="switch__text">Fill</span></label>
              {/if}
              <label class="inline">Opacity <input type="range" min="0.1" max="1" step="0.05" value={style.opacity} onchange={(e) => setStyle("opacity", e.currentTarget.valueAsNumber)} /></label>
            {:else if t === "highlight"}
              <div class="row">
                {#each ["#ffd400", "#7cf29c", "#7cc7ff", "#ff9ecf"] as c}
                  <button class={["btn btn--icon btn--sm", style.highlight === c && "is-active"]} type="button" aria-label="Highlight colour {c}" onclick={() => setStyle("highlight", c)}><span class="dot" style:background={c}></span></button>
                {/each}
              </div>
            {:else if t === "whiteout"}
              <p class="muted">Covers content with white. The text underneath remains in the file — use Redact to remove it.</p>
            {:else if t === "select" && !current}
              <p class="muted">Pick a tool, then click or drag on a page. Select a mark to move it, resize it from its corner, or nudge it with the arrow keys.</p>
            {/if}
          </div>
        {/if}

        {#if current}
          <div class="row">
            {#if mode !== "crop"}<button class="btn btn--sm" type="button" onclick={duplicateSelected}><Icon name="duplicate" size={16} /> Duplicate</button>{/if}
            <button class="btn btn--sm btn--danger" type="button" onclick={deleteSelected}><Icon name="trash" size={16} /> Delete</button>
          </div>
        {/if}

        {#if mode !== "organize" && visibleMarks.length}
          <div class="stack" style="--stack-gap: var(--space-2)">
            <span class="label">On the pages ({visibleMarks.length})</span>
            <ul class="mark-list list-plain">
              {#each visibleMarks as m (m.id)}
                <li><button class={["mark-list__item", selected === m.id && "is-active"]} type="button" onclick={() => (selected = m.id)}><span class="mono">p.{m.page + 1}</span> {markLabel(m)}</button></li>
              {/each}
            </ul>
          </div>
        {/if}
      </aside>
    </div>
  {/if}
</div>

<input bind:this={imageInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onchange={chooseImage} />

<Modal bind:open={showPad} title="Your signature">
  <SignaturePad onsave={saveSignature} oncancel={() => (showPad = false)} />
</Modal>

<Modal bind:open={askPassword} title="Password needed">
  <form
    class="stack"
    style="--stack-gap: var(--space-4)"
    onsubmit={(e) => {
      e.preventDefault();
      askPassword = false;
      if (file) open(file, passwordDraft);
    }}
  >
    <p>This PDF is protected. Its password is used only on this device.</p>
    <div class="field"><label class="field__label" for="studio-password">Password</label><input class="input" id="studio-password" type="password" autocomplete="off" bind:value={passwordDraft} /></div>
    <button class="btn btn--primary" type="submit" disabled={!passwordDraft}>Unlock</button>
  </form>
</Modal>

<style>
  .studio {
    display: grid;
    gap: var(--space-4);
  }
  .modes {
    justify-self: start;
    flex-wrap: wrap;
  }
  .loading {
    display: grid;
    gap: var(--space-3);
  }
  .toolbar {
    position: sticky;
    top: var(--header-h);
    z-index: var(--layer-sticky);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-4);
    padding: var(--space-2) var(--space-3);
    background: var(--color-surface);
    border: var(--border-thin) solid var(--color-border-strong);
    box-shadow: var(--shadow-print-sm);
  }
  .toolbar__group {
    display: flex;
    gap: var(--space-1);
  }
  .toolbar__group + .toolbar__group {
    padding-left: var(--space-3);
    border-left: var(--border-thin) solid var(--color-divider);
  }
  .toolbar__file {
    flex: 1 1 8rem;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--color-text-muted);
    font-size: var(--text-sm);
    text-align: right;
  }
  :global(.btn.is-active),
  .mark-list__item.is-active {
    background: var(--color-accent-tint);
    border-color: var(--color-accent);
    color: var(--color-accent-text);
  }
  .studio__body {
    display: grid;
    gap: var(--space-4);
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
  }
  @media (min-width: 64rem) {
    .studio__body {
      grid-template-columns: minmax(0, 1fr) 18rem;
    }
    .inspector {
      position: sticky;
      top: calc(var(--header-h) + 4.5rem);
      max-height: calc(100vh - var(--header-h) - 6rem);
      overflow: auto;
    }
  }
  .desk {
    display: grid;
    justify-items: center;
    gap: var(--space-6);
    padding: var(--space-6);
    background: var(--color-desk);
    border: var(--border-thin) solid var(--color-divider);
    min-height: 60vh;
    max-height: 80vh;
    overflow: auto;
  }
  .desk--grid {
    display: block;
  }
  .desk__page {
    display: grid;
    justify-items: center;
    gap: var(--space-2);
  }
  .desk__number {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
  .inspector {
    padding: var(--space-4);
    background: var(--color-surface);
    border: var(--border-thin) solid var(--color-border);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }
  .inline {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-sm);
  }
  .size {
    width: 5rem;
  }
  .swatch {
    width: 3rem;
    padding: var(--space-1);
  }
  .dot {
    width: 1rem;
    height: 1rem;
    border-radius: var(--radius-round);
    border: var(--border-thin) solid var(--color-border);
  }
  .sig-preview {
    max-height: 5rem;
    max-width: 100%;
    justify-self: start;
    padding: var(--space-2);
    background: var(--color-document);
    border: var(--border-thin) solid var(--color-divider);
  }
  .mark-list {
    display: grid;
    max-height: 14rem;
    overflow: auto;
    border: var(--border-thin) solid var(--color-divider);
  }
  .mark-list__item {
    width: 100%;
    display: flex;
    gap: var(--space-2);
    padding: var(--space-1-5) var(--space-2);
    border: 0;
    border-bottom: var(--border-thin) solid var(--color-divider);
    background: transparent;
    color: var(--color-text);
    font: inherit;
    font-size: var(--text-sm);
    text-align: left;
    cursor: pointer;
  }
  .mark-list__item:hover {
    background: var(--color-sunken);
  }
</style>
