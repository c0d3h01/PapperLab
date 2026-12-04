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

<button class="btn btn--ghost btn--icon" type="button" onclick={toggle} aria-pressed={dark} aria-label="Dark theme">
  <Icon name={dark ? "sun" : "moon"} />
</button>
