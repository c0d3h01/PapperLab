<script lang="ts">
  import { ICONS, type IconName } from "./icons";
  let { name, size = 20, label, class: cls = "" }: { name: IconName | string; size?: number; label?: string; class?: string } = $props();
  const body = $derived(ICONS[name as IconName] ?? ICONS.file);
</script>

<svg
  class={["icon", cls]}
  data-icon={name}
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="1.7"
  stroke-linecap="round"
  stroke-linejoin="round"
  role={label ? "img" : undefined}
  aria-label={label}
  aria-hidden={label ? undefined : "true"}
>{@html body}</svg>
