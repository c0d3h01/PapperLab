<script lang="ts">
  import Icon from "./Icon.svelte";
  import RichText from "./RichText.svelte";
  import { TOOL_MAP, toolHref } from "~/catalog/tools";
  import type { OutputFile, ToolResult } from "~/engine/types";
  import { formatBytes } from "~/engine/util/files";
  import { download, handOff } from "~/lib/files";
  import { driveAvailable, saveToDrive } from "~/lib/drive";
  import { toast } from "~/lib/toast.svelte";

  let { result, toolId, onreset, resetLabel = "Start over" }: { result: ToolResult; toolId: string; onreset: () => void; resetLabel?: string } = $props();

  const NEXT = ["compress", "merge", "sign", "protect", "page-numbers", "watermark", "ocr", "summarize", "pdf-to-word", "organize"];
  const pdfs = $derived(result.files.filter((f) => f.type === "application/pdf"));
  const next = $derived(NEXT.filter((id) => id !== toolId && TOOL_MAP[id]).map((id) => TOOL_MAP[id]!).slice(0, 6));
  let saving = $state<string | null>(null);

  async function drive(f: OutputFile) {
    saving = f.name;
    try {
      const link = await saveToDrive(f.name, f.bytes, f.type);
      toast(link ? `Saved “${f.name}” to Google Drive (PaperLab folder).` : "Saved to Google Drive.", "success");
    } catch (e) {
      toast((e as Error).message, "danger");
    } finally {
      saving = null;
    }
  }
  async function continueWith(id: string) {
    const t = TOOL_MAP[id]!;
    try {
      await handOff(pdfs.slice(0, t.maxFiles));
    } catch {
      // Without IndexedDB the next tool simply starts empty.
    }
    location.href = t.studio ? `/studio/?mode=${t.studio}` : toolHref(id);
  }
  function json() {
    const bytes = new TextEncoder().encode(JSON.stringify(result.data, null, 2));
    download({ name: `${toolId}-details.json`, type: "application/json", bytes });
  }
</script>

<section class="results stack" aria-labelledby="results-title" style="--stack-gap: var(--space-5)">
  <div class="results__head">
    <span class="tag tag--success"><span class="tag__dot"></span>Done on this device</span>
    <h2 id="results-title" class="panel__title">Your result</h2>
  </div>

  {#if result.files.length}
    <ul class="downloads list-plain">
      {#each result.files as f, i (f.name + i)}
        <li class="download">
          <Icon name="file" />
          <span class="download__name" title={f.name}>{f.name}</span>
          <span class="download__size mono">{formatBytes(f.bytes.length)}</span>
          <span class="download__actions">
            {#if driveAvailable()}
              <button class="btn btn--sm" type="button" onclick={() => drive(f)} aria-busy={saving === f.name} disabled={saving !== null}><Icon name="drive" size={16} /> Drive</button>
            {/if}
            <button class={["btn btn--sm", i === 0 && "btn--primary"]} type="button" onclick={() => download(f)}><Icon name="download" size={16} /> Download</button>
          </span>
        </li>
      {/each}
    </ul>
  {/if}

  {#if result.report?.length}
    <dl class="report">
      {#each result.report as r}
        <div class="report__row" data-tone={r.tone ?? "neutral"}>
          <dt>{r.label}</dt>
          <dd>{r.value}</dd>
        </div>
      {/each}
    </dl>
  {/if}

  {#if result.text}
    <div class="results__text card card--flat"><RichText text={result.text} /></div>
  {/if}

  {#if result.data !== undefined}
    <button class="btn btn--sm" type="button" onclick={json}><Icon name="export" size={16} /> Download details (JSON)</button>
  {/if}

  <div class="results__foot">
    <button class="btn" type="button" onclick={onreset}><Icon name="refresh" size={16} /> {resetLabel}</button>
    {#if pdfs.length && next.length}
      <div class="continue">
        <span class="label">Continue with</span>
        <div class="continue__list">
          {#each next as t (t.id)}
            <button class="btn btn--quiet btn--sm" type="button" onclick={() => continueWith(t.id)}><Icon name={t.icon} size={16} /> {t.short}</button>
          {/each}
        </div>
      </div>
    {/if}
  </div>
</section>

<style>
  .results__head {
    display: grid;
    gap: var(--space-2);
    justify-items: start;
  }
  .downloads {
    display: grid;
    border: var(--border-thin) solid var(--color-divider);
  }
  .download {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-3);
    background: var(--color-surface);
  }
  .download + .download {
    border-top: var(--border-thin) solid var(--color-divider);
  }
  .download__name {
    flex: 1 1 12rem;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: var(--weight-semibold);
  }
  .download__size {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
  .download__actions {
    display: flex;
    gap: var(--space-2);
  }
  .report {
    display: grid;
    margin: 0;
    border-top: var(--border-thin) solid var(--color-divider);
  }
  .report__row {
    display: grid;
    grid-template-columns: minmax(8rem, 1fr) 2fr;
    gap: var(--space-4);
    padding: var(--space-2) 0;
    border-bottom: var(--border-thin) solid var(--color-divider);
  }
  .report dt {
    font: var(--label-font);
    letter-spacing: var(--tracking-label);
    text-transform: uppercase;
    color: var(--color-text-muted);
    padding-top: 0.15em;
  }
  .report dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .report__row[data-tone="good"] dd {
    color: var(--color-success);
  }
  .report__row[data-tone="warn"] dd {
    color: var(--color-warning);
  }
  .report__row[data-tone="bad"] dd {
    color: var(--color-danger);
  }
  .results__text {
    max-height: 28rem;
    overflow: auto;
  }
  .results__foot {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-4);
  }
  .continue {
    display: grid;
    gap: var(--space-2);
  }
  .continue__list {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
  }
</style>
