<script lang="ts">
  import { onMount } from "svelte";
  import { health } from "~/engine/api";

  // The device always works; the chip says whether the optional cloud features are reachable.
  let status = $state<"checking" | "full" | "partial">("checking");
  let title = $state("Checking optional cloud features…");
  onMount(async () => {
    const h = await health(AbortSignal.timeout(6000));
    const ai = Boolean(h?.features.ai);
    const capture = Boolean(h?.features.urlCapture);
    status = ai && capture ? "full" : "partial";
    title = `Files are processed on this device. AI tools: ${ai ? "available" : "offline"}. Web capture: ${capture ? "available" : "offline"}.`;
  });
</script>

<span class="status-chip" {title}>
  <span class="status-chip__dot" data-status={status === "full" ? "full" : "partial"} aria-hidden="true"></span>
  <span>On device</span>
  <span class="visually-hidden">{title}</span>
</span>
