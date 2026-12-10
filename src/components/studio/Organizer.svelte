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
  let gridWidth = $state(800);
  // Two columns on phones, ~12rem cards elsewhere; the thumbnail fills its card.
  const columns = $derived(Math.max(2, Math.floor((gridWidth + 16) / (gridWidth < 560 ? 150 : 208))));
  const THUMB = $derived(Math.min(170, Math.floor((gridWidth - (columns - 1) * 12) / columns) - 20));

  function move(from: number, to: number) {
    if (to < 0 || to >= order.length || from === to) return;
    onbegin();
    const next = [...order];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    order = next;
  }
  // The angle on screen keeps counting past 360 so a turn from 270 to 0
  // spins forward a quarter instead of back three quarters.
  let spins = $state<Record<string, number>>({});
  const norm = (a: number) => ((a % 360) + 360) % 360;
  const shown = (s: Slot) => (spins[s.key] !== undefined && norm(spins[s.key]!) === s.rotate ? spins[s.key]! : s.rotate);
  function rotate(i: number, d: number) {
    onbegin();
    const s = order[i]!;
    spins[s.key] = shown(s) + d;
    s.rotate = norm(s.rotate + d);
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

<ol class="grid list-plain" aria-label="Pages in their new order" bind:clientWidth={gridWidth} style:--cols={columns}>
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
        <div style:transform="rotate({shown(slot)}deg)" class="slot__page">
          <PageView {pdf} index={slot.source} width={aspect >= 1 ? THUMB / aspect : THUMB} {aspect} label={`Page ${slot.source + 1}`} />
        </div>
      </div>
      <div class="slot__meta">
        <span class="slot__num">{i + 1}</span>
        {#if slot.source !== i}<span class="muted">was {slot.source + 1}</span>{/if}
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
    width: 100%;
    display: grid;
    grid-template-columns: repeat(var(--cols, 4), minmax(0, 1fr));
    gap: var(--space-3);
  }
  .slot {
    display: grid;
    gap: var(--space-2);
    padding: var(--space-2-5);
    border: var(--border-thin) solid var(--color-divider);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    cursor: grab;
    transition: border-color var(--duration-fast) var(--ease-out), opacity var(--duration-fast) var(--ease-out), transform var(--motion-snappy);
  }
  .slot:hover {
    border-color: var(--color-border);
  }
  .slot--dragging {
    opacity: 0.4;
    transform: scale(0.97);
  }
  .slot--over {
    border-color: var(--color-brass);
    box-shadow: -4px 0 0 var(--color-brass);
  }
  .slot__thumb {
    display: grid;
    place-items: center;
    border-radius: var(--radius-sm);
    background: var(--color-desk);
    overflow: hidden;
  }
  .slot__page {
    /* Rotation settles with a little give, as a turned page would. */
    transition: transform var(--spring-bouncy-duration) var(--spring-bouncy);
  }
  .slot__meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: var(--text-xs);
  }
  .slot__num {
    font-weight: var(--weight-bold);
    font-variant-numeric: tabular-nums;
  }
  .slot__actions {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: var(--space-0-5);
  }
  .slot__actions :global(.btn) {
    min-width: 0;
    --button-height: 2rem;
  }
  @media (max-width: 39.99rem) {
    .slot__actions {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }
  .slot__actions :global(.flip) {
    transform: rotate(180deg);
  }
</style>
