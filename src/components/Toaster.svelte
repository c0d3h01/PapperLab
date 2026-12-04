<script lang="ts">
  import { dismiss, toasts } from "~/lib/toast.svelte";
  import Icon from "./Icon.svelte";
</script>

<div class="toaster" role="status" aria-live="polite">
  {#each toasts as t (t.id)}
    <div class="toast" data-tone={t.tone}>
      <span>{t.message}</span>
      <button class="btn btn--quiet btn--icon btn--sm" type="button" aria-label="Dismiss" onclick={() => dismiss(t.id)}><Icon name="close" size={16} /></button>
    </div>
  {/each}
</div>

<style>
  .toaster {
    position: fixed;
    right: var(--space-4);
    bottom: var(--space-4);
    z-index: var(--layer-toast);
    display: grid;
    gap: var(--space-2);
    max-width: min(26rem, calc(100vw - 2 * var(--space-4)));
  }
  .toast {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
    background: var(--color-inverse);
    color: var(--color-on-inverse);
    box-shadow: var(--shadow-float);
    border-left: var(--border-thick) solid var(--color-accent);
    font-size: var(--text-sm);
  }
  .toast span {
    flex: 1;
  }
  .toast[data-tone="success"] { border-left-color: var(--color-success); }
  .toast[data-tone="danger"] { border-left-color: var(--color-danger); }
  .toast[data-tone="warning"] { border-left-color: var(--color-warning); }
  .toast :global(.btn) {
    --_fg: var(--color-on-inverse);
  }
</style>
