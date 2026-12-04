<script lang="ts">
  import Dropzone from "./Dropzone.svelte";
  import Icon from "./Icon.svelte";
  import { toolHref, toolsForExtension } from "~/catalog/tools";
  import type { Tool } from "~/catalog/types";
  import { handOff, readFile, type Picked } from "~/lib/files";
  import { extOf } from "~/engine/util/files";
  import { toast } from "~/lib/toast.svelte";

  // Home-page drop target: reads the file, suggests tools for its type and
  // carries it to the chosen tool so it does not have to be picked twice.
  let picked = $state<Picked[]>([]);
  let suggestions = $state<Tool[]>([]);
  let going = $state("");

  const FEATURED = ["compress", "merge", "split", "pdf-to-word", "sign", "ocr", "summarize", "protect", "pdf-to-jpg"];

  async function onfiles(files: File[]) {
    try {
      picked = await Promise.all(files.map((f) => readFile(f)));
    } catch (e) {
      toast((e as Error).message, "danger");
      return;
    }
    const exts = new Set(picked.map((f) => extOf(f.name)));
    const sets = [...exts].map((e) => toolsForExtension(e));
    let tools = sets.reduce<Tool[]>((acc, s, i) => (i === 0 ? s : acc.filter((t) => s.includes(t))), sets[0] ?? []);
    if (picked.length > 1) tools = tools.filter((t) => t.multiple);
    tools.sort((a, b) => rank(a) - rank(b));
    suggestions = tools.slice(0, 9);
    if (!suggestions.length) toast("PaperLab has no tool for that kind of file yet.", "warning");
  }
  function rank(t: Tool) {
    const i = FEATURED.indexOf(t.id);
    return i < 0 ? 100 + (t.popular ? 0 : 50) : i;
  }
  async function go(t: Tool) {
    going = t.id;
    try {
      await handOff(picked.slice(0, t.maxFiles));
    } catch {
      // Private browsing can block IndexedDB; the person picks the file again.
    }
    location.href = t.studio ? `/studio/?mode=${t.studio}` : toolHref(t.id);
  }
</script>

{#if !suggestions.length}
  <Dropzone accept=".pdf,image/*,.docx,.pptx,.xlsx,.csv,.html,.htm" multiple label="Choose a file" hint="PDF, Office, images or HTML. Nothing is uploaded." {onfiles} />
{:else}
  <div class="stack" style="--stack-gap: var(--space-4)">
    <p class="picked">
      <Icon name="file" />
      <span><strong>{picked.length === 1 ? picked[0]!.name : `${picked.length} files`}</strong> — what would you like to do?</span>
    </p>
    <ul class="suggest list-plain">
      {#each suggestions as t (t.id)}
        <li>
          <button class="suggest__item" type="button" onclick={() => go(t)} aria-busy={going === t.id} disabled={Boolean(going)}>
            <Icon name={t.icon} />
            <span>{t.name}</span>
          </button>
        </li>
      {/each}
    </ul>
    <button class="btn btn--quiet btn--sm" type="button" onclick={() => ((picked = []), (suggestions = []))}>Choose a different file</button>
  </div>
{/if}

<style>
  .picked {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
    overflow-wrap: anywhere;
  }
  .suggest {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
    gap: var(--space-2);
  }
  .suggest__item {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: 100%;
    min-height: var(--size-hit);
    padding: var(--space-2) var(--space-3);
    border: var(--border-thin) solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-text);
    font: inherit;
    font-weight: var(--weight-medium);
    text-align: left;
    cursor: pointer;
    transition: border-color var(--duration-fast) var(--ease-out), background var(--duration-fast) var(--ease-out);
  }
  .suggest__item:hover {
    border-color: var(--color-accent);
    background: var(--color-accent-tint);
  }
  .suggest__item:focus-visible {
    outline: var(--border-thick) solid var(--color-focus);
    outline-offset: 2px;
  }
</style>
