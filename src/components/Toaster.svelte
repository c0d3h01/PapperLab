<script lang="ts">
  import { dismiss, toasts } from "~/lib/toast.svelte";
  import Icon from "./Icon.svelte";
  import { flip } from "svelte/animate";
  import { fly } from "svelte/transition";
  import { prefersReducedMotion } from "svelte/motion";
  import { MediaQuery } from "svelte/reactivity";
  // Svelte transitions ignore the CSS duration tokens, so honour reduced
  // motion here directly.
  // Reduced motion: toasts still fade, they just do not travel.
  const ms = (n: number) => (prefersReducedMotion.current ? 0 : n);
  const travel = (n: number) => (prefersReducedMotion.current ? 0 : n);
  // A toast leaves the way it came: back down into the corner on wide
  // screens, back up under the top bar on phones.
  const phone = new MediaQuery("max-width: 39.99rem");
</script>

<div class="toaster" role="status" aria-live="polite">
  {#each toasts as t (t.id)}
    <div class="toast" data-tone={t.tone} animate:flip={{ duration: ms(200) }} out:fly={{ y: travel(phone.current ? -12 : 12), duration: 160, opacity: 0 }}>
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
    width: max-content;
    max-width: min(26rem, calc(100vw - 2 * var(--space-4)));
    /* The stack itself never takes clicks; only the toasts do. */
    pointer-events: none;
  }
  /* Phones: toasts drop in under the top bar, clear of the tab bar, the
     Studio dock and the sticky run buttons at the bottom of the screen. */
  @media (max-width: 39.99rem) {
    .toaster {
      top: calc(var(--topbar-h) + var(--space-2) + env(safe-area-inset-top));
      bottom: auto;
      left: var(--space-3);
      right: var(--space-3);
      width: auto;
      max-width: none;
    }
  }
  .toast {
    pointer-events: auto;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-1-5) var(--space-1-5) var(--space-1-5) var(--space-4);
    border-radius: var(--radius-md);
    background: var(--material-dark);
    backdrop-filter: var(--material-blur);
    color: var(--color-on-inverse);
    box-shadow: var(--shadow-float), var(--material-sheen);
    font-size: var(--text-sm);
    /* A transition, not keyframes: toasts arrive in bursts, and a
       transition retargets where keyframes would restart. */
    transition:
      opacity var(--duration-slow) ease,
      transform var(--motion-move);
    @starting-style {
      opacity: 0;
      transform: translateY(100%);
    }
  }
  .toast::before {
    content: "";
    flex: none;
    width: 0.5rem;
    height: 0.5rem;
    border-radius: var(--radius-round);
    background: var(--color-highlight);
  }
  .toast span {
    flex: 1;
  }
  .toast[data-tone="success"]::before { background: var(--color-dot-success); }
  .toast[data-tone="danger"]::before { background: var(--color-dot-danger); }
  /* On phones the stack hangs under the top bar, so toasts drop in from above. */
  @media (max-width: 39.99rem) {
    .toast {
      @starting-style {
        transform: translateY(-100%);
      }
    }
  }
  .toast :global(.btn) {
    --_fg: var(--color-on-inverse);
  }
  .toast :global(.btn:hover) {
    --_bg: color-mix(in srgb, var(--color-on-inverse) 12%, transparent);
  }
</style>
