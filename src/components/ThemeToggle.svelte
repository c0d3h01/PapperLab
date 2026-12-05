<script lang="ts">
  import Icon from "./Icon.svelte";
  let dark = $state(typeof document !== "undefined" && document.documentElement.dataset.theme === "dark");
  function toggle() {
    dark = !dark;
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    try {
      localStorage.setItem("paperlab-theme", dark ? "dark" : "light");
    } catch {
      // storage may be blocked; the choice lasts for this page only
    }
  }
</script>

<button class="btn btn--quiet btn--icon theme-toggle" type="button" onclick={toggle} aria-pressed={dark} aria-label="Dark theme" title={dark ? "Switch to light theme" : "Switch to dark theme"}>
  <Icon name={dark ? "sun" : "moon"} />
</button>

<style>
  .theme-toggle {
    border-radius: var(--radius-pill);
  }
  .theme-toggle[aria-pressed="true"] {
    --_bg: transparent;
    --_border: transparent;
  }
</style>
