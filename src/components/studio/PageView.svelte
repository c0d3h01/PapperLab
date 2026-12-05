<script lang="ts">
  import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
  import type { Snippet } from "svelte";

  // One pdf.js page, rendered lazily when it scrolls into view and again
  // (debounced) when its display width changes. Overlays go in `children`.
  let {
    pdf,
    index,
    width,
    aspect,
    rotate = 0,
    label,
    children,
  }: { pdf: PDFDocumentProxy; index: number; width: number; aspect: number; rotate?: number; label?: string; children?: Snippet } = $props();

  let host: HTMLDivElement;
  let canvas: HTMLCanvasElement;
  let visible = $state(false);
  let rendered = $state(0);
  let task: RenderTask | null = null;

  $effect(() => {
    // Where the desk scrolls on its own (tablet and desktop), observe against
    // it so the pages just below its edge are rendered before they appear.
    const desk = host.closest<HTMLElement>("[data-scroll-root]");
    const root = desk && desk.clientHeight <= window.innerHeight ? desk : null;
    const io = new IntersectionObserver(([e]) => (visible = Boolean(e?.isIntersecting)), { root, rootMargin: "800px 0px" });
    io.observe(host);
    return () => io.disconnect();
  });

  $effect(() => {
    if (!visible || !width) return;
    const target = width;
    if (Math.abs(target - rendered) < 2) return;
    const timer = setTimeout(() => draw(target), rendered ? 180 : 0);
    return () => clearTimeout(timer);
  });

  $effect(() => () => task?.cancel());

  async function draw(target: number) {
    task?.cancel();
    const page = await pdf.getPage(index + 1);
    const base = page.getViewport({ scale: 1 });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const viewport = page.getViewport({ scale: (target / base.width) * dpr });
    const off = document.createElement("canvas");
    off.width = Math.ceil(viewport.width);
    off.height = Math.ceil(viewport.height);
    task = page.render({ canvas: off, viewport, background: "#ffffff" });
    try {
      await task.promise;
    } catch {
      return; // cancelled
    } finally {
      task = null;
    }
    canvas.width = off.width;
    canvas.height = off.height;
    canvas.getContext("2d")!.drawImage(off, 0, 0);
    rendered = target;
  }
</script>

<div class="page" bind:this={host} style:width="{width}px" style:height="{width * aspect}px" role="img" aria-label={label ?? `Page ${index + 1}`}>
  <canvas bind:this={canvas} class="page__canvas" class:page__canvas--ready={rendered > 0} style:transform={rotate ? `rotate(${rotate}deg)` : undefined}></canvas>
  {#if !rendered}<span class="page__loading tabular">{index + 1}</span>{/if}
  {@render children?.()}
</div>

<style>
  .page {
    position: relative;
    background: var(--color-document);
    box-shadow: var(--shadow-page);
    flex: none;
  }
  .page__canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    transition: opacity var(--duration-fast) var(--ease-out), transform var(--duration-base) var(--ease-out);
  }
  .page__canvas--ready {
    opacity: 1;
  }
  .page__loading {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    color: var(--color-text-subtle);
    font-size: var(--text-sm);
  }
</style>
