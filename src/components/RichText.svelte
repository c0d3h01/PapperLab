<script lang="ts">
  // Renders tool text output ("markdown-light": paragraphs, "- " bullets,
  // "#" headings, **bold** and `code`) as elements, never as HTML, so
  // document text cannot inject markup.
  import { inline } from "~/lib/richtext";

  let { text }: { text: string } = $props();
  type Block = { kind: "p" | "h" | "ul"; lines: string[] };
  const blocks = $derived.by(() => {
    const out: Block[] = [];
    for (const raw of text.split(/\n{2,}/)) {
      const lines = raw.split("\n").map((l) => l.trim()).filter(Boolean);
      if (!lines.length) continue;
      if (lines.every((l) => /^[-*•]\s+/.test(l))) out.push({ kind: "ul", lines: lines.map((l) => l.replace(/^[-*•]\s+/, "")) });
      else if (lines.length === 1 && /^#{1,4}\s/.test(lines[0]!)) out.push({ kind: "h", lines: [lines[0]!.replace(/^#+\s*/, "")] });
      else out.push({ kind: "p", lines });
    }
    return out;
  });
</script>

{#snippet runs(line: string)}{#each inline(line) as r}{#if r.kind === "strong"}<strong>{r.text}</strong>{:else if r.kind === "code"}<code>{r.text}</code>{:else}{r.text}{/if}{/each}{/snippet}

<div class="prose">
  {#each blocks as b}
    {#if b.kind === "h"}<h3>{@render runs(b.lines[0]!)}</h3>
    {:else if b.kind === "ul"}<ul>{#each b.lines as l}<li>{@render runs(l)}</li>{/each}</ul>
    {:else}<p>{@render runs(b.lines.join(" "))}</p>{/if}
  {/each}
</div>
