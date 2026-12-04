<script lang="ts">
  import type { Picked } from "~/lib/files";
  import { formatBytes } from "~/engine/util/files";
  import Icon from "./Icon.svelte";

  let { files = $bindable(), ordered = false }: { files: Picked[]; ordered?: boolean } = $props();

  function move(i: number, d: number) {
    const j = i + d;
    if (j < 0 || j >= files.length) return;
    const next = [...files];
    [next[i], next[j]] = [next[j]!, next[i]!];
    files = next;
  }
</script>

<ol class="file-list list-plain" aria-label="Selected files">
  {#each files as f, i (f.id)}
    <li class="file-row">
      {#if ordered}<span class="file-row__index mono">{String(i + 1).padStart(2, "0")}</span>{/if}
      <Icon name="file" />
      <span class="file-row__name" title={f.name}>{f.name}</span>
      <span class="file-row__size mono">{formatBytes(f.size)}</span>
      {#if ordered && files.length > 1}
        <button class="btn btn--quiet btn--icon btn--sm" type="button" aria-label={`Move ${f.name} up`} disabled={i === 0} onclick={() => move(i, -1)}><Icon name="chevron" size={16} /></button>
        <button class="btn btn--quiet btn--icon btn--sm down" type="button" aria-label={`Move ${f.name} down`} disabled={i === files.length - 1} onclick={() => move(i, 1)}><Icon name="chevron" size={16} /></button>
      {/if}
      <button class="btn btn--quiet btn--icon btn--sm" type="button" aria-label={`Remove ${f.name}`} onclick={() => (files = files.filter((x) => x.id !== f.id))}><Icon name="close" size={16} /></button>
    </li>
  {/each}
</ol>

<style>
  .file-list {
    display: grid;
    border: var(--border-thin) solid var(--color-divider);
  }
  .file-row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-2) var(--space-2) var(--space-3);
    background: var(--color-surface);
  }
  .file-row + .file-row {
    border-top: var(--border-thin) solid var(--color-divider);
  }
  .file-row__index {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
  .file-row__name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: var(--weight-medium);
  }
  .file-row__size {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
  .file-row :global(.btn:not(.down) .icon) {
    transform: none;
  }
  .file-row button[aria-label^="Move"] :global(.icon) {
    transform: rotate(-90deg);
  }
  .file-row button.down :global(.icon) {
    transform: rotate(90deg);
  }
</style>
