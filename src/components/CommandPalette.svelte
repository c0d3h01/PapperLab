<script lang="ts" module>
  export interface PaletteTool {
    id: string;
    name: string;
    tagline: string;
    group: string;
    groupName: string;
    icon: string;
    runtime: string;
    keywords: string;
  }
</script>

<script lang="ts">
  import { onMount, tick } from "svelte";
  import Icon from "./Icon.svelte";

  // Tool search for every page: "/" or Ctrl/⌘+K, or any [data-palette] button.
  let { tools }: { tools: PaletteTool[] } = $props();

  let dialog: HTMLDialogElement;
  let input = $state<HTMLInputElement>();
  let open = $state(false);
  let query = $state("");
  let active = $state(0);

  const PAGES: PaletteTool[] = [
    { id: "__studio", name: "Studio", tagline: "Edit, sign, organize, redact and crop on the page", group: "page", groupName: "Page", icon: "studio", runtime: "device", keywords: "studio editor visual" },
    { id: "__tools", name: "All tools", tagline: "Browse every tool by job", group: "page", groupName: "Page", icon: "tools", runtime: "device", keywords: "all tools browse list" },
    { id: "__privacy", name: "Privacy", tagline: "What stays on your device and what does not", group: "page", groupName: "Page", icon: "lock", runtime: "device", keywords: "privacy security data" },
  ];
  const href = (t: PaletteTool) => (t.id === "__studio" ? "/studio/" : t.id === "__tools" ? "/tools/" : t.id === "__privacy" ? "/privacy/" : `/tools/${t.id}/`);

  const results = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (!q) return tools.filter((t) => ["merge", "compress", "edit", "sign", "split", "pdf-to-word", "ocr", "ask-pdf"].includes(t.id));
    const words = q.split(/\s+/);
    const score = (t: PaletteTool) => {
      const name = t.name.toLowerCase();
      if (name.startsWith(q)) return 0;
      if (name.includes(q)) return 1;
      return 2;
    };
    return [...tools, ...PAGES].filter((t) => words.every((w) => `${t.name} ${t.tagline} ${t.keywords} ${t.groupName}`.toLowerCase().includes(w))).sort((a, b) => score(a) - score(b)).slice(0, 12);
  });

  $effect(() => {
    void query;
    active = 0;
  });

  async function show() {
    if (open) return;
    open = true;
    query = "";
    dialog.showModal();
    await tick();
    input?.focus();
  }
  function hide() {
    open = false;
    if (dialog.open) dialog.close();
  }
  function go(t: PaletteTool | undefined) {
    if (!t) return;
    location.href = href(t);
  }

  onMount(() => {
    const click = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest("[data-palette]")) {
        e.preventDefault();
        show();
      }
    };
    const key = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest("input, textarea, select, [contenteditable]");
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey)) {
        e.preventDefault();
        if (open) hide();
        else show();
      }
    };
    document.addEventListener("click", click);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("click", click);
      document.removeEventListener("keydown", key);
    };
  });

  function onkey(e: KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      active = (active + 1) % Math.max(1, results.length);
      document.getElementById(`palette-${active}`)?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      active = (active - 1 + results.length) % Math.max(1, results.length);
      document.getElementById(`palette-${active}`)?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      e.preventDefault();
      go(results[active]);
    }
  }
</script>

<dialog
  bind:this={dialog}
  class="palette"
  aria-label="Search tools"
  onclose={() => (open = false)}
  onclick={(e) => {
    if (e.target === dialog) hide();
  }}
>
  <div class="palette__box">
    <div class="palette__search">
      <Icon name="search" size={20} />
      <input
        bind:this={input}
        bind:value={query}
        class="palette__input"
        type="search"
        placeholder="What do you need to do?"
        aria-label="Search tools"
        aria-controls="palette-list"
        aria-activedescendant={results.length ? `palette-${active}` : undefined}
        role="combobox"
        aria-expanded="true"
        autocomplete="off"
        spellcheck="false"
        onkeydown={onkey}
      />
      <button class="btn btn--quiet btn--sm" type="button" onclick={hide}>Close</button>
    </div>
    <p class="palette__hint">{query.trim() ? `${results.length} match${results.length === 1 ? "" : "es"}` : "Popular tools"}</p>
    <ul class="palette__list list-plain" id="palette-list" role="listbox" aria-label="Tools">
      {#each results as t, i (t.id)}
        <li id="palette-{i}" role="option" aria-selected={i === active}>
          <a class="palette__item" class:is-active={i === active} href={href(t)} data-group={t.group} onmouseenter={() => (active = i)}>
            <span class="palette__icon"><Icon name={t.icon} size={20} /></span>
            <span class="palette__text">
              <span class="palette__name">{t.name}</span>
              <span class="palette__tagline">{t.tagline}</span>
            </span>
            <span class="palette__group">{t.runtime === "ai" ? "AI · " : ""}{t.groupName}</span>
          </a>
        </li>
      {:else}
        <li class="palette__empty">No tool matches “{query}”. Try a file type, like “word” or “jpg”.</li>
      {/each}
    </ul>
    <p class="palette__keys"><kbd class="kbd">↑</kbd><kbd class="kbd">↓</kbd> to move, <kbd class="kbd">Enter</kbd> to open, <kbd class="kbd">Esc</kbd> to close</p>
  </div>
</dialog>

<style>
  .palette {
    width: min(40rem, calc(100vw - 2 * var(--space-3)));
    max-height: min(36rem, calc(100dvh - 2 * var(--space-6)));
    margin: max(var(--space-6), 10vh) auto auto;
    padding: 0;
    border: 0;
    border-radius: var(--radius-lg);
    background: var(--color-surface);
    color: var(--color-text);
    box-shadow: var(--shadow-float);
    overflow: hidden;
  }
  .palette::backdrop {
    background: color-mix(in srgb, var(--color-chrome) 55%, transparent);
    backdrop-filter: blur(3px);
  }
  .palette[open] {
    animation: palette-in var(--duration-base) var(--ease-out);
  }
  .palette__box {
    display: grid;
    grid-template-rows: auto auto minmax(0, 1fr) auto;
    max-height: inherit;
  }
  .palette__search {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-3) var(--space-2) var(--space-5);
    border-bottom: var(--border-thin) solid var(--color-divider);
    color: var(--color-text-muted);
  }
  .palette__input {
    flex: 1;
    min-width: 0;
    min-height: var(--size-control-lg);
    border: 0;
    background: transparent;
    font-size: var(--text-lg);
    color: var(--color-text);
  }
  .palette__input:focus-visible {
    outline: none;
  }
  .palette__input::-webkit-search-cancel-button {
    display: none;
  }
  .palette__hint {
    padding: var(--space-3) var(--space-5) var(--space-1);
    font-size: var(--text-xs);
    font-weight: var(--weight-semibold);
    color: var(--color-text-muted);
  }
  .palette__list {
    overflow: auto;
    padding: var(--space-1) var(--space-2) var(--space-2);
  }
  .palette__item {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-sm);
    color: inherit;
    text-decoration: none;
  }
  .palette__item.is-active {
    background: var(--color-brass-tint);
  }
  .palette__icon {
    display: grid;
    place-items: center;
    width: 2.25rem;
    height: 2.25rem;
    border-radius: var(--radius-sm);
    color: var(--_ink, var(--color-text-soft));
    background: color-mix(in srgb, var(--_fill, var(--color-text)) 12%, transparent);
  }
  .palette__text {
    display: grid;
    flex: 1;
    min-width: 0;
  }
  .palette__name {
    font-weight: var(--weight-semibold);
  }
  .palette__tagline {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .palette__group {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
    white-space: nowrap;
  }
  .palette__empty {
    padding: var(--space-6) var(--space-3);
    color: var(--color-text-muted);
    text-align: center;
  }
  .palette__keys {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-3) var(--space-5);
    border-top: var(--border-thin) solid var(--color-divider);
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
  @media (max-width: 40rem) {
    .palette {
      width: 100vw;
      max-width: 100vw;
      height: 100dvh;
      max-height: 100dvh;
      margin: 0;
      border-radius: 0;
    }
    .palette__keys,
    .palette__group {
      display: none;
    }
  }
  @keyframes palette-in {
    from {
      opacity: 0;
      transform: translateY(-8px) scale(0.98);
    }
  }
</style>
