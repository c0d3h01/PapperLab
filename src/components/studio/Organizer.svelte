<script lang="ts" module>
  export interface Slot {
    key: string;
    source: number;
    rotate: number;
  }
</script>

<script lang="ts">
  import type { PDFDocumentProxy } from "pdfjs-dist";
  import Icon from "../Icon.svelte";
  import PageView from "./PageView.svelte";
  import type { PageInfo } from "./model";

  // Page grid for reordering, rotating, duplicating and removing pages.
  // Drag and drop for pointers; every action also has a button for keyboards.
  let { pdf, pages, order = $bindable(), onbegin }: { pdf: PDFDocumentProxy; pages: PageInfo[]; order: Slot[]; onbegin: () => void } = $props();

  let dragging = $state<string | null>(null);
  let over = $state<number | null>(null);
  const THUMB = 150;

  function move(from: number, to: number) {
    if (to < 0 || to >= order.length || from === to) return;
    onbegin();
    const next = [...order];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    order = next;
  }
  function rotate(i: number, d: number) {
    onbegin();
    order[i]!.rotate = (((order[i]!.rotate + d) % 360) + 360) % 360;
  }
  function duplicate(i: number) {
    onbegin();
    const s = order[i]!;
    order = [...order.slice(0, i + 1), { ...s, key: crypto.randomUUID() }, ...order.slice(i + 1)];
  }
  function remove(i: number) {
    if (order.length <= 1) return;
    onbegin();
    order = order.filter((_, j) => j !== i);
  }
  function drop(i: number) {
    const from = order.findIndex((s) => s.key === dragging);
    if (from >= 0) move(from, from < i ? i - 1 : i);
    dragging = null;
    over = null;
  }
</script>

<ol class="grid list-plain" aria-label="Pages in their new order">
  {#each order as slot, i (slot.key)}
    {@const info = pages[slot.source]!}
    {@const aspect = info.height / info.width}
    <li
      class="slot"
      class:slot--dragging={dragging === slot.key}
      class:slot--over={over === i}
      draggable="true"
      ondragstart={(e) => {
        dragging = slot.key;
        e.dataTransfer?.setData("text/plain", slot.key);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
      }}
      ondragend={() => ((dragging = null), (over = null))}
      ondragover={(e) => {
        e.preventDefault();
        over = i;
      }}
      ondrop={(e) => {
        e.preventDefault();
        drop(i);
      }}
    >
      <div class="slot__thumb" style:height="{THUMB + 8}px">
        <!-- A square frame fits the page in either orientation. -->
        <div style:transform="rotate({slot.rotate}deg)" class="slot__page">
          <PageView {pdf} index={slot.source} width={aspect >= 1 ? THUMB / aspect : THUMB} {aspect} label={`Page ${slot.source + 1}`} />
        </div>
      </div>
      <div class="slot__meta">
        <span class="mono">{i + 1}</span>
        {#if slot.source !== i}<span class="muted mono">was {slot.source + 1}</span>{/if}
      </div>
      <div class="slot__actions">
        <button class="btn btn--quiet btn--icon btn--sm" type="button" aria-label="Move page {i + 1} earlier" disabled={i === 0} onclick={() => move(i, i - 1)}><Icon name="chevron" size={16} class="flip" /></button>
        <button class="btn btn--quiet btn--icon btn--sm" type="button" aria-label="Rotate page {i + 1} left" onclick={() => rotate(i, -90)}><Icon name="undo" size={16} /></button>
        <button class="btn btn--quiet btn--icon btn--sm" type="button" aria-label="Rotate page {i + 1} right" onclick={() => rotate(i, 90)}><Icon name="redo" size={16} /></button>
        <button class="btn btn--quiet btn--icon btn--sm" type="button" aria-label="Duplicate page {i + 1}" onclick={() => duplicate(i)}><Icon name="duplicate" size={16} /></button>
        <button class="btn btn--quiet btn--icon btn--sm" type="button" aria-label="Remove page {i + 1}" disabled={order.length <= 1} onclick={() => remove(i)}><Icon name="trash" size={16} /></button>
        <button class="btn btn--quiet btn--icon btn--sm" type="button" aria-label="Move page {i + 1} later" disabled={i === order.length - 1} onclick={() => move(i, i + 1)}><Icon name="chevron" size={16} /></button>
      </div>
    </li>
  {/each}
</ol>

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr));
    gap: var(--space-4);
  }
  .slot {
    display: grid;
    gap: var(--space-2);
    padding: var(--space-3);
    background: var(--color-surface);
    border: var(--border-thin) solid var(--color-border);
    cursor: grab;
    transition: border-color var(--duration-fast) var(--ease-out), opacity var(--duration-fast) var(--ease-out);
  }
  .slot--dragging {
    opacity: 0.4;
  }
  .slot--over {
    border-color: var(--color-accent);
    box-shadow: -4px 0 0 var(--color-accent);
  }
  .slot__thumb {
    display: grid;
    place-items: center;
    background: var(--color-desk);
    overflow: hidden;
  }
  .slot__page {
    transition: transform var(--duration-base) var(--ease-out);
  }
  .slot__meta {
    display: flex;
    justify-content: space-between;
    font-size: var(--text-sm);
  }
  .slot__actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
  }
  .slot__actions :global(.flip) {
    transform: rotate(180deg);
  }
</style>
