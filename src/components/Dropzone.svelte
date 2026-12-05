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
  {#if compact}
    <button class="btn btn--ghost dropzone__add" type="button" onclick={() => input.click()}><Icon name="plus" size={18} /> {label}</button>
    {#if driveAvailable()}
      <button class="btn btn--ghost" type="button" onclick={drive} aria-busy={busy}><Icon name="drive" size={18} /> Drive</button>
    {/if}
    <span class="dropzone__hint">or drop files here</span>
  {:else}
    <span class="dropzone__badge"><Icon name="upload" size={26} /></span>
    <p class="dropzone__title">Drop {multiple ? "files" : "a file"} here</p>
    <div class="dropzone__actions">
      <button class="btn btn--primary btn--lg" type="button" onclick={() => input.click()}>{label}</button>
      {#if driveAvailable()}
        <button class="btn btn--lg" type="button" onclick={drive} aria-busy={busy}><Icon name="drive" /> Google Drive</button>
      {/if}
    </div>
    {#if hint}<p class="dropzone__hint"><Icon name="lock" size={14} /> {hint}</p>{/if}
  {/if}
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
    gap: var(--space-4);
    padding: var(--space-10) var(--space-5);
    border: var(--border-thick) dashed var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-sunken);
    text-align: center;
    color: var(--color-text-muted);
    transition: border-color var(--duration-fast), background var(--duration-fast), transform var(--duration-base) var(--ease-spring);
  }
  .dropzone--over {
    border-color: var(--color-brass);
    background: var(--color-brass-tint);
    transform: scale(1.01);
  }
  .dropzone__badge {
    display: grid;
    place-items: center;
    width: 3.5rem;
    height: 3.5rem;
    border-radius: var(--radius-round);
    background: var(--color-surface);
    color: var(--color-accent-text);
    box-shadow: var(--shadow-sheet);
  }
  .dropzone--over .dropzone__badge {
    color: var(--color-brass-text);
    animation: dz-bob 0.9s var(--ease-in-out) infinite alternate;
  }
  @media (prefers-reduced-motion: reduce) {
    .dropzone--over .dropzone__badge {
      animation: none;
    }
  }
  .dropzone__title {
    font-family: var(--font-display);
    font-size: var(--text-2xl);
    line-height: var(--leading-snug);
    color: var(--color-text);
  }
  .dropzone__actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-2);
  }
  .dropzone__hint {
    max-width: 34rem;
    font-size: var(--text-xs);
    line-height: var(--leading-snug);
  }
  .dropzone__hint :global(.icon) {
    display: inline-block;
    vertical-align: -0.2em;
    margin-right: var(--space-1);
  }
  .dropzone--compact {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-items: start;
    gap: var(--space-2) var(--space-3);
    padding: var(--space-2);
    border-width: var(--border-thin);
    border-radius: var(--radius-md);
    text-align: left;
  }
  .dropzone--compact .dropzone__hint {
    padding-right: var(--space-2);
  }
  @keyframes dz-bob {
    to {
      transform: translateY(-4px);
    }
  }
</style>
