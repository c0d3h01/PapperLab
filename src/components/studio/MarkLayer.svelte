<script lang="ts">
  import { bounds, clamp, isBox, translate, uid, type DrawTool, type PageInfo, type Style, type UIMark } from "./model";

  // Interactive overlay for one page: draws marks as SVG (in PDF points,
  // so stroke widths match the export) and turns pointer gestures into
  // marks. All positions are stored as fractions of the displayed page.
  let {
    page,
    info,
    scale,
    marks,
    tool,
    style,
    selected = $bindable(),
    placing,
    onbegin,
    oncreate,
    onremove,
  }: {
    page: number;
    info: PageInfo;
    scale: number;
    marks: UIMark[];
    tool: DrawTool;
    style: Style;
    selected: string | null;
    placing: { src: string; aspect: number; kind: "image" | "signature" } | null;
    onbegin: () => void;
    oncreate: (m: UIMark) => UIMark;
    onremove: (id: string) => void;
  } = $props();

  const W = $derived(info.width);
  const H = $derived(info.height);
  const interactive = $derived(tool === "select" || tool === "crop");
  const handle = $derived(10 / scale);
  const FONTS = { sans: "Helvetica, Arial, sans-serif", serif: "'Times New Roman', Times, serif", mono: "'Courier New', Courier, monospace" };

  let svg: SVGSVGElement;
  type Drag = { kind: "create" | "move" | "resize" | "p1" | "p2"; mark: UIMark; fx: number; fy: number; last: [number, number]; ratio?: number };
  let drag: Drag | null = null;
  let focusNew = $state<string | null>(null);

  function frac(e: PointerEvent): [number, number] {
    const r = svg.getBoundingClientRect();
    return [clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)];
  }

  function down(e: PointerEvent) {
    if (e.button !== 0) return;
    const [fx, fy] = frac(e);
    if (tool === "select") {
      selected = null;
      return;
    }
    e.preventDefault();
    onbegin();
    let m: UIMark | null = null;
    const id = uid();
    switch (tool) {
      case "rect":
      case "ellipse":
        m = { id, page, type: tool, x: fx, y: fy, w: 0, h: 0, stroke: style.color, fill: style.fill, strokeWidth: style.strokeWidth, opacity: style.opacity };
        break;
      case "highlight":
        m = { id, page, type: "highlight", x: fx, y: fy, w: 0, h: 0, color: style.highlight, opacity: 0.4 };
        break;
      case "whiteout":
      case "redact":
      case "crop":
        m = { id, page, type: tool, x: fx, y: fy, w: 0, h: 0 };
        break;
      case "line":
      case "arrow":
        m = { id, page, type: tool, x1: fx, y1: fy, x2: fx, y2: fy, color: style.color, width: style.strokeWidth, opacity: style.opacity };
        break;
      case "ink":
        m = { id, page, type: "ink", points: [[fx, fy]], color: style.color, width: style.strokeWidth, opacity: style.opacity };
        break;
      case "text": {
        const w = Math.min(0.4, 1 - fx);
        m = { id, page, type: "text", x: fx, y: fy, w: Math.max(w, 0.05), h: (style.size * 1.25) / H, text: "", size: style.size, color: style.color, font: style.font, bold: style.bold, italic: style.italic, opacity: style.opacity };
        focusNew = id;
        break;
      }
      case "image":
      case "signature": {
        if (!placing) return;
        const w = Math.min(placing.kind === "signature" ? 0.28 : 0.4, 0.95);
        const h = Math.min(0.95, (w * W * placing.aspect) / H);
        m = { id, page, type: placing.kind, src: placing.src, x: clamp(fx - w / 2, 0, 1 - w), y: clamp(fy - h / 2, 0, 1 - h), w, h };
        break;
      }
    }
    if (!m) return;
    const created = oncreate(m);
    selected = created.id;
    if (tool === "text" || tool === "image" || tool === "signature") return;
    drag = { kind: "create", mark: created, fx, fy, last: [fx, fy] };
    svg.setPointerCapture(e.pointerId);
  }

  function grab(e: PointerEvent, m: UIMark, kind: Drag["kind"] = "move") {
    if (!interactive || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    selected = m.id;
    onbegin();
    const [fx, fy] = frac(e);
    drag = { kind, mark: m, fx, fy, last: [fx, fy] };
    svg.setPointerCapture(e.pointerId);
  }

  function move(e: PointerEvent) {
    if (!drag) return;
    const [fx, fy] = frac(e);
    const m = drag.mark;
    if (drag.kind === "create") {
      if (isBox(m)) {
        m.x = Math.min(drag.fx, fx);
        m.y = Math.min(drag.fy, fy);
        m.w = Math.abs(fx - drag.fx);
        m.h = Math.abs(fy - drag.fy);
      } else if (m.type === "ink") {
        const [lx, ly] = drag.last;
        if (Math.hypot((fx - lx) * W, (fy - ly) * H) * scale > 2) {
          m.points.push([fx, fy]);
          drag.last = [fx, fy];
        }
      } else if (m.type === "line" || m.type === "arrow") {
        m.x2 = fx;
        m.y2 = fy;
      }
    } else if (drag.kind === "move") {
      translate(m, fx - drag.last[0], fy - drag.last[1]);
      drag.last = [fx, fy];
    } else if (drag.kind === "resize" && isBox(m)) {
      m.w = clamp(fx - m.x, 0.01, 1 - m.x);
      if (m.type !== "text") m.h = clamp(fy - m.y, 0.005, 1 - m.y);
      if ((m.type === "image" || m.type === "signature") && !e.shiftKey) {
        // Keep the picture's proportions unless Shift is held.
        if (drag.ratio) m.h = clamp((m.w * W * drag.ratio) / H, 0.005, 1 - m.y);
      }
    } else if ((drag.kind === "p1" || drag.kind === "p2") && (m.type === "line" || m.type === "arrow")) {
      if (drag.kind === "p1") [m.x1, m.y1] = [fx, fy];
      else [m.x2, m.y2] = [fx, fy];
    }
  }

  function up() {
    if (!drag) return;
    const m = drag.mark;
    if (drag.kind === "create") {
      const b = bounds(m);
      const tiny = m.type === "ink" ? m.points.length < 2 : (b.w * W) * scale < 4 && (b.h * H) * scale < 4;
      if (tiny) {
        onremove(m.id);
        selected = null;
      }
    }
    drag = null;
  }

  function startResize(e: PointerEvent, m: UIMark) {
    grab(e, m, "resize");
    if (drag && isBox(m) && m.w > 0) drag.ratio = (m.h * H) / (m.w * W);
  }

  /** Keeps a text mark's height in step with its rendered content. */
  function measure(el: HTMLElement, m: UIMark) {
    const ro = new ResizeObserver(() => {
      if (m.type === "text" && el.offsetHeight) m.h = Math.min(1 - m.y, el.offsetHeight / (H * scale));
    });
    ro.observe(el);
    return { destroy: () => ro.disconnect() };
  }

  function autofocus(el: HTMLTextAreaElement, id: string) {
    if (focusNew === id) {
      requestAnimationFrame(() => el.focus());
      focusNew = null;
    }
  }

  const crop = $derived(marks.find((m) => m.type === "crop"));
  const arrowHead = (m: { x1: number; y1: number; x2: number; y2: number; width: number }) => {
    const x2 = m.x2 * W;
    const y2 = m.y2 * H;
    const ang = Math.atan2(y2 - m.y1 * H, x2 - m.x1 * W);
    const len = Math.max(8, m.width * 4);
    const a = (d: number) => `${x2 - len * Math.cos(ang + d)},${y2 - len * Math.sin(ang + d)}`;
    return `${x2},${y2} ${a(0.45)} ${a(-0.45)}`;
  };
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<svg
  bind:this={svg}
  class="layer"
  class:layer--draw={!interactive}
  viewBox="0 0 {W} {H}"
  onpointerdown={down}
  onpointermove={move}
  onpointerup={up}
  onpointercancel={up}
>
  {#if crop && isBox(crop)}
    <path class="m-crop-shade" fill-rule="evenodd" d="M0 0H{W}V{H}H0Z M{crop.x * W} {crop.y * H}h{crop.w * W}v{crop.h * H}h{-crop.w * W}Z" />
  {/if}
  {#each marks as m (m.id)}
    {@const op = "opacity" in m && m.opacity !== undefined ? m.opacity : 1}
    <g class="mark" class:mark--interactive={interactive} opacity={op} onpointerdown={(e) => grab(e, m)}>
      {#if m.type === "rect"}
        <rect x={m.x * W} y={m.y * H} width={m.w * W} height={m.h * H} fill={m.fill ?? "transparent"} stroke={m.stroke ?? "none"} stroke-width={m.strokeWidth ?? 1} />
      {:else if m.type === "ellipse"}
        <ellipse cx={(m.x + m.w / 2) * W} cy={(m.y + m.h / 2) * H} rx={(m.w * W) / 2} ry={(m.h * H) / 2} fill={m.fill ?? "transparent"} stroke={m.stroke ?? "none"} stroke-width={m.strokeWidth ?? 1} />
      {:else if m.type === "highlight"}
        <rect class="m-highlight" x={m.x * W} y={m.y * H} width={m.w * W} height={m.h * H} fill={m.color} />
      {:else if m.type === "whiteout"}
        <rect class="m-whiteout" x={m.x * W} y={m.y * H} width={m.w * W} height={m.h * H} />
      {:else if m.type === "redact"}
        <rect class="m-redact" x={m.x * W} y={m.y * H} width={m.w * W} height={m.h * H} />
      {:else if m.type === "crop"}
        <rect class="m-crop" x={m.x * W} y={m.y * H} width={m.w * W} height={m.h * H} />
      {:else if m.type === "line" || m.type === "arrow"}
        <line x1={m.x1 * W} y1={m.y1 * H} x2={m.x2 * W} y2={m.y2 * H} stroke={m.color} stroke-width={m.width} stroke-linecap="round" />
        {#if m.type === "arrow"}<polygon points={arrowHead(m)} fill={m.color} />{/if}
        <line class="hit" x1={m.x1 * W} y1={m.y1 * H} x2={m.x2 * W} y2={m.y2 * H} stroke-width={12 / scale} />
      {:else if m.type === "ink"}
        <polyline points={m.points.map(([x, y]) => `${x * W},${y * H}`).join(" ")} fill="none" stroke={m.color} stroke-width={m.width} stroke-linecap="round" stroke-linejoin="round" />
        <polyline class="hit" points={m.points.map(([x, y]) => `${x * W},${y * H}`).join(" ")} fill="none" stroke-width={12 / scale} />
      {:else if m.type === "image" || m.type === "signature"}
        <image href={m.src} x={m.x * W} y={m.y * H} width={m.w * W} height={m.h * H} preserveAspectRatio="none" />
      {:else if m.type === "text"}
        <rect class="hit-fill" x={m.x * W} y={m.y * H} width={m.w * W} height={m.h * H} />
      {/if}
    </g>
  {/each}

  {#each marks.filter((m) => m.id === selected) as m (m.id)}
    {@const b = bounds(m)}
    <rect class="selection" x={b.x * W} y={b.y * H} width={Math.max(b.w * W, 1)} height={Math.max(b.h * H, 1)} />
    {#if interactive && isBox(m)}
      <rect class="handle" x={(m.x + m.w) * W - handle / 2} y={(m.y + m.h) * H - handle / 2} width={handle} height={handle} onpointerdown={(e) => startResize(e, m)} />
    {:else if interactive && (m.type === "line" || m.type === "arrow")}
      <circle class="handle" cx={m.x1 * W} cy={m.y1 * H} r={handle / 2} onpointerdown={(e) => grab(e, m, "p1")} />
      <circle class="handle" cx={m.x2 * W} cy={m.y2 * H} r={handle / 2} onpointerdown={(e) => grab(e, m, "p2")} />
    {/if}
  {/each}
</svg>

{#each marks as m (m.id)}
  {#if m.type === "text"}
    {@const css = `left:${m.x * 100}%;top:${m.y * 100}%;width:${m.w * 100}%;font-size:${m.size * scale}px;color:${m.color};font-family:${FONTS[m.font]};font-weight:${m.bold ? 700 : 400};font-style:${m.italic ? "italic" : "normal"};text-align:${m.align ?? "left"};opacity:${m.opacity ?? 1}`}
    {#if selected === m.id}
      <textarea class="text-mark text-mark--editing" style={css} rows="1" aria-label="Text on page {page + 1}" bind:value={m.text} use:measure={m} use:autofocus={m.id} onpointerdown={(e) => e.stopPropagation()}></textarea>
    {:else}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="text-mark" class:text-mark--interactive={interactive} style={css} use:measure={m} onpointerdown={(e) => grab(e as PointerEvent, m)}>{m.text || " "}</div>
    {/if}
  {/if}
{/each}

<style>
  .layer {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    touch-action: pan-x pan-y;
  }
  .layer--draw {
    cursor: crosshair;
    touch-action: none;
  }
  .mark--interactive {
    cursor: move;
    touch-action: none;
  }
  .layer--draw .mark {
    pointer-events: none;
  }
  .hit {
    stroke: transparent;
    fill: none;
  }
  .hit-fill {
    fill: transparent;
  }
  .m-highlight {
    mix-blend-mode: multiply;
  }
  .m-whiteout {
    fill: var(--color-document);
    stroke: var(--color-border);
    stroke-dasharray: 3 3;
    vector-effect: non-scaling-stroke;
  }
  .m-redact {
    fill: var(--color-redaction);
  }
  .m-crop {
    fill: transparent;
    stroke: var(--color-accent);
    stroke-width: 2;
    stroke-dasharray: 6 4;
    vector-effect: non-scaling-stroke;
  }
  .m-crop-shade {
    fill: color-mix(in srgb, var(--color-inverse) 55%, transparent);
    pointer-events: none;
  }
  .selection {
    fill: none;
    stroke: var(--color-page-select);
    stroke-width: 1.5;
    stroke-dasharray: 4 3;
    vector-effect: non-scaling-stroke;
    pointer-events: none;
  }
  .handle {
    fill: var(--color-document);
    stroke: var(--color-page-select);
    stroke-width: 2;
    vector-effect: non-scaling-stroke;
    cursor: nwse-resize;
    touch-action: none;
  }
  circle.handle {
    cursor: grab;
  }
  .text-mark {
    position: absolute;
    margin: 0;
    padding: 0;
    border: 0;
    line-height: 1.2;
    white-space: pre-wrap;
    overflow-wrap: break-word;
    background: transparent;
    pointer-events: none;
    resize: none;
    overflow: hidden;
    field-sizing: content;
  }
  .text-mark--interactive {
    pointer-events: auto;
    cursor: move;
  }
  .text-mark--editing {
    pointer-events: auto;
    outline: var(--border-thin) dashed var(--color-page-select);
    min-height: 1.2em;
  }
</style>
