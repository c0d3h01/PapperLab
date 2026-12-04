<script lang="ts">
  import type { Snippet } from "svelte";
  import Icon from "./Icon.svelte";

  // Native <dialog>: focus trapping, Escape and inertness come from the browser.
  let { open = $bindable(false), title, children, actions }: { open: boolean; title: string; children: Snippet; actions?: Snippet } = $props();
  let dialog: HTMLDialogElement;
  $effect(() => {
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  });
</script>

<dialog bind:this={dialog} class="modal" aria-labelledby="modal-title" onclose={() => (open = false)}>
  <header class="modal__head">
    <h2 id="modal-title">{title}</h2>
    <button class="btn btn--quiet btn--icon" type="button" aria-label="Close" onclick={() => (open = false)}><Icon name="close" /></button>
  </header>
  <div class="modal__body">{@render children()}</div>
  {#if actions}<footer class="modal__foot">{@render actions()}</footer>{/if}
</dialog>

<style>
  .modal {
    width: min(32rem, calc(100vw - 2 * var(--space-4)));
    padding: 0;
    border: var(--border-thin) solid var(--color-border-strong);
    background: var(--color-surface);
    color: var(--color-text);
    box-shadow: var(--shadow-float);
  }
  .modal::backdrop {
    background: color-mix(in srgb, var(--color-inverse) 45%, transparent);
  }
  .modal__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-3) var(--space-3) var(--space-3) var(--space-5);
    border-bottom: var(--border-thin) solid var(--color-divider);
  }
  .modal__head h2 {
    font-size: var(--text-lg);
  }
  .modal__body {
    padding: var(--space-5);
  }
  .modal__foot {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-5) var(--space-5);
  }
</style>
