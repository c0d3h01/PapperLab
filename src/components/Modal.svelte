<script lang="ts">
  import type { Snippet } from "svelte";
  import Icon from "./Icon.svelte";

  // Native <dialog>: focus trapping, Escape and inertness come from the browser.
  let { open = $bindable(false), title, children, actions }: { open: boolean; title: string; children: Snippet; actions?: Snippet } = $props();
  let dialog: HTMLDialogElement;
  const titleId = `modal-${Math.random().toString(36).slice(2, 9)}`;
  $effect(() => {
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  });
</script>

<dialog bind:this={dialog} class="modal" aria-labelledby={titleId} onclose={() => (open = false)}>
  <header class="modal__head">
    <h2 id={titleId}>{title}</h2>
    <button class="btn btn--quiet btn--icon" type="button" aria-label="Close" onclick={() => (open = false)}><Icon name="close" /></button>
  </header>
  <div class="modal__body">{@render children()}</div>
  {#if actions}<footer class="modal__foot">{@render actions()}</footer>{/if}
</dialog>

<style>
  .modal {
    width: min(32rem, calc(100vw - 2 * var(--space-4)));
    max-height: calc(100dvh - 2 * var(--space-6));
    padding: 0;
    border: 0;
    border-radius: var(--radius-lg);
    background: var(--material-thick);
    backdrop-filter: var(--material-thick-blur);
    color: var(--color-text);
    box-shadow: var(--shadow-float), var(--material-sheen);
    /* Enter and exit are CSS transitions on the native open state, so a
       closed dialog is closed at once and never lingers over the page. */
    --_from: translateY(6px) scale(0.97);
    transition:
      opacity var(--duration-base) var(--ease-out),
      transform var(--motion-move),
      overlay var(--duration-base) allow-discrete,
      display var(--duration-base) allow-discrete;
  }
  /* Leaving is quicker than arriving: the person has already decided. */
  .modal:not([open]) {
    opacity: 0;
    transform: var(--_from);
    pointer-events: none;
    transition-duration: var(--duration-fast);
  }
  @starting-style {
    .modal[open] {
      opacity: 0;
      transform: var(--_from);
    }
  }
  .modal::backdrop {
    background: color-mix(in srgb, var(--color-chrome) 50%, transparent);
    backdrop-filter: var(--scrim-blur);
    transition:
      opacity var(--duration-base) var(--ease-out),
      overlay var(--duration-base) allow-discrete,
      display var(--duration-base) allow-discrete;
  }
  .modal:not([open])::backdrop {
    opacity: 0;
  }
  @starting-style {
    .modal[open]::backdrop {
      opacity: 0;
    }
  }
  .modal__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-4) var(--space-3) var(--space-2) var(--space-6);
  }
  .modal__head h2 {
    font-size: var(--text-2xl);
  }
  .modal__body {
    padding: var(--space-2) var(--space-6) var(--space-6);
  }
  .modal__foot {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
    padding: 0 var(--space-6) var(--space-6);
  }
  /* Phones: a sheet that slides up from the bottom edge. */
  @media (max-width: 39.99rem) {
    .modal {
      width: 100vw;
      max-width: 100vw;
      margin: auto 0 0;
      border-radius: var(--radius-xl) var(--radius-xl) 0 0;
      padding-bottom: env(safe-area-inset-bottom);
    }
    .modal {
      --_from: translateY(100%);
    }
    .modal__head::before {
      content: "";
      position: absolute;
      top: var(--space-2);
      left: 50%;
      width: 2.5rem;
      height: 0.25rem;
      margin-left: -1.25rem;
      border-radius: var(--radius-pill);
      background: var(--color-sunken-strong);
    }
    .modal__head {
      padding-left: var(--space-5);
    }
    .modal__body {
      padding-inline: var(--space-5);
    }
  }
</style>
