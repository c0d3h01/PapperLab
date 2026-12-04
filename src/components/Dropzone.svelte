<script lang="ts">
  import Icon from "./Icon.svelte";
  import { driveAvailable, pickFromDrive } from "~/lib/drive";

  let {
    accept = "",
    multiple = false,
    label = "Choose files",
    hint = "",
    compact = false,
    onfiles,
  }: { accept?: string; multiple?: boolean; label?: string; hint?: string; compact?: boolean; onfiles: (files: File[], source: "device" | "drive") => void } = $props();

  let over = $state(false);
  let input: HTMLInputElement;
  let busy = $state(false);

  function drop(e: DragEvent) {
    e.preventDefault();
    over = false;
    const files = [...(e.dataTransfer?.files ?? [])];
    if (files.length) onfiles(multiple ? files : files.slice(0, 1), "device");
  }
  async function drive() {
    busy = true;
    try {
      const files = await pickFromDrive({ accept, multiple });
      if (files.length) onfiles(files, "drive");
    } finally {
      busy = false;
    }
  }
</script>

<div
  class="dropzone"
  class:dropzone--over={over}
  class:dropzone--compact={compact}
  role="presentation"
  ondragenter={(e) => (e.preventDefault(), (over = true))}
  ondragover={(e) => e.preventDefault()}
  ondragleave={(e) => {
    if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) over = false;
  }}
  ondrop={drop}
>
  <Icon name="upload" size={compact ? 20 : 28} />
  {#if !compact}<p class="dropzone__title">Drop {multiple ? "files" : "a file"} here</p>{/if}
  <div class="dropzone__actions">
    <button class="btn btn--primary" type="button" onclick={() => input.click()}>{label}</button>
    {#if driveAvailable()}
      <button class="btn" type="button" onclick={drive} aria-busy={busy}><Icon name="drive" /> Google Drive</button>
    {/if}
  </div>
  {#if hint}<p class="dropzone__hint">{hint}</p>{/if}
  <input
    bind:this={input}
    type="file"
    {accept}
    {multiple}
    hidden
    onchange={() => {
      const files = [...(input.files ?? [])];
      input.value = "";
      if (files.length) onfiles(files, "device");
    }}
  />
</div>

<style>
  .dropzone {
    display: grid;
    justify-items: center;
    gap: var(--space-3);
    padding: var(--space-10) var(--space-6);
    border: var(--border-thick) dashed var(--color-border);
    background: var(--color-sunken);
    text-align: center;
    color: var(--color-text-muted);
    transition: border-color var(--duration-fast), background var(--duration-fast);
  }
  .dropzone--compact {
    grid-auto-flow: column;
    padding: var(--space-3) var(--space-4);
    justify-content: start;
  }
  .dropzone--over {
    border-color: var(--color-accent);
    background: var(--color-accent-tint);
  }
  .dropzone__title {
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: var(--weight-bold);
    color: var(--color-text);
  }
  .dropzone__actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-2);
  }
  .dropzone__hint {
    font-size: var(--text-xs);
    font-family: var(--font-mono);
  }
</style>
