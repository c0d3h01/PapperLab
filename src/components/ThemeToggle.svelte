<script lang="ts">
  import Icon from "./Icon.svelte";
  let dark = $state(typeof document !== "undefined" && document.documentElement.dataset.theme === "dark");
  let spun = $state(false); // only animate the icon after a real toggle
  function apply() {
    spun = true;
    dark = !dark;
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    try {
      localStorage.setItem("paperlab-theme", dark ? "dark" : "light");
    } catch {
      // storage may be blocked; the choice lasts for this page only
    }
  }
  // Cross-fade the page between themes where the browser can, unless the
  // person has asked for less motion.
  function toggle() {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!still && document.startViewTransition) document.startViewTransition(apply);
    else apply();
  }
</script>

<button class="btn btn--quiet btn--icon theme-toggle" type="button" onclick={toggle} aria-pressed={dark} aria-label="Dark theme" title={dark ? "Switch to light theme" : "Switch to dark theme"}>
  {#key dark}<span class="theme-toggle__icon" class:spin={spun}><Icon name={dark ? "sun" : "moon"} /></span>{/key}
</button>

<style>
  .theme-toggle {
    border-radius: var(--radius-pill);
  }
  .theme-toggle__icon {
    display: grid;
  }
  .theme-toggle__icon.spin {
    animation: theme-spin var(--duration-slow) var(--ease-spring);
  }
  @keyframes theme-spin {
    from {
      opacity: 0;
      transform: rotate(-90deg) scale(0.6);
    }
  }
  .theme-toggle[aria-pressed="true"] {
    --_bg: transparent;
    --_border: transparent;
  }
</style>
