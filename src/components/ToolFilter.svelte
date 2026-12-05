<script lang="ts">
  import Icon from "./Icon.svelte";
  let query = $state("");
  // Filters the server-rendered cards in place, so the page works without JavaScript too.
  $effect(() => {
    const q = query.trim().toLowerCase();
    let shown = 0;
    for (const card of document.querySelectorAll<HTMLElement>(".tool-card[data-keywords]")) {
      const hit = !q || q.split(/\s+/).every((w) => card.dataset.keywords!.includes(w));
      card.hidden = !hit;
      if (hit) shown++;
    }
    for (const s of document.querySelectorAll<HTMLElement>("[data-section]")) s.hidden = !s.querySelector(".tool-card:not([hidden])");
    const none = document.getElementById("no-results");
    if (none) none.hidden = shown > 0;
  });
</script>

<label class="search">
  <Icon name="search" />
  <span class="visually-hidden">Filter tools</span>
  <input class="input" type="search" placeholder="Filter: compress, sign, excel…" bind:value={query} autocomplete="off" />
</label>

<style>
  .search {
    position: relative;
    display: block;
  }
  .search :global(.icon) {
    position: absolute;
    left: var(--space-4);
    top: 50%;
    transform: translateY(-50%);
    color: var(--color-text-muted);
    pointer-events: none;
  }
  .search .input {
    padding-left: var(--space-12);
    border-radius: var(--radius-pill);
    border-color: var(--color-divider);
  }
</style>
