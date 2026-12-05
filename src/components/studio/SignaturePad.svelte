<script lang="ts">
  import { imageDataUrl } from "./model";

  // Draw, type or upload a signature. The result is a tightly cropped PNG
  // with a transparent background; it stays in this tab's memory only.
  let { onsave, oncancel }: { onsave: (sig: { src: string; aspect: number }) => void; oncancel: () => void } = $props();

  type Tab = "draw" | "type" | "upload";
  let tab = $state<Tab>("draw");
  let ink = $state("#1a1d21");
  let typed = $state("");
  let typeface = $state(0);
  let drawn = $state(false);
  let canvas = $state<HTMLCanvasElement>();
  let uploadError = $state("");

  const INKS = [
    { value: "#1a1d21", label: "Black" },
    { value: "#1d3fbb", label: "Blue" },
    { value: "#8f1d14", label: "Red" },
  ];
  const FACES = [
    { label: "Script", css: "'Segoe Script', 'Brush Script MT', 'Snell Roundhand', cursive" },
    { label: "Italic serif", css: "italic 1em Georgia, 'Times New Roman', serif" },
    { label: "Handwritten", css: "'Bradley Hand', 'Comic Sans MS', 'Segoe Print', cursive" },
  ];

  let points: [number, number][] = [];
  let ctx: CanvasRenderingContext2D | null = null;

  $effect(() => {
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const r = canvas.getBoundingClientRect();
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
    ctx = canvas.getContext("2d")!;
    ctx.scale(dpr, dpr);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    drawn = false;
  });

  function pos(e: PointerEvent): [number, number] {
    const r = canvas!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }
  function start(e: PointerEvent) {
    canvas!.setPointerCapture(e.pointerId);
    points = [pos(e)];
  }
  function draw(e: PointerEvent) {
    if (!points.length || !ctx) return;
    const p = pos(e);
    const prev = points[points.length - 1]!;
    points.push(p);
    // Pressure where available; otherwise thin out slightly with speed.
    const speed = Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    ctx.lineWidth = e.pressure && e.pointerType === "pen" ? 1 + e.pressure * 3 : Math.max(1.4, 3 - speed / 18);
    ctx.strokeStyle = ink;
    ctx.beginPath();
    if (points.length > 2) {
      const pp = points[points.length - 3]!;
      ctx.moveTo((pp[0] + prev[0]) / 2, (pp[1] + prev[1]) / 2);
      ctx.quadraticCurveTo(prev[0], prev[1], (prev[0] + p[0]) / 2, (prev[1] + p[1]) / 2);
    } else {
      ctx.moveTo(prev[0], prev[1]);
      ctx.lineTo(p[0], p[1]);
    }
    ctx.stroke();
    drawn = true;
  }
  function end() {
    points = [];
  }
  function clear() {
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawn = false;
  }

  /** Crops a canvas to its non-transparent pixels plus a small margin. */
  function trimmed(source: HTMLCanvasElement): { src: string; aspect: number } | null {
    const g = source.getContext("2d")!;
    const { width, height } = source;
    const data = g.getImageData(0, 0, width, height).data;
    let x0 = width, y0 = height, x1 = -1, y1 = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 3]! > 8) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < 0) return null;
    const pad = Math.round(Math.max(width, height) * 0.02);
    x0 = Math.max(0, x0 - pad);
    y0 = Math.max(0, y0 - pad);
    x1 = Math.min(width - 1, x1 + pad);
    y1 = Math.min(height - 1, y1 + pad);
    const out = document.createElement("canvas");
    out.width = x1 - x0 + 1;
    out.height = y1 - y0 + 1;
    out.getContext("2d")!.drawImage(source, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
    return { src: out.toDataURL("image/png"), aspect: out.height / out.width };
  }

  function typedSignature() {
    const c = document.createElement("canvas");
    c.width = 1400;
    c.height = 360;
    const g = c.getContext("2d")!;
    const face = FACES[typeface]!.css;
    g.font = face.startsWith("italic") ? face.replace("1em", "150px") : `150px ${face}`;
    g.fillStyle = ink;
    g.textBaseline = "middle";
    g.fillText(typed.trim(), 30, c.height / 2, c.width - 60);
    return trimmed(c);
  }

  async function upload(e: Event & { currentTarget: HTMLInputElement }) {
    uploadError = "";
    const f = e.currentTarget.files?.[0];
    if (!f) return;
    try {
      const img = await imageDataUrl(f, 1600);
      onsave({ src: img.src, aspect: img.height / img.width });
    } catch {
      uploadError = "That image could not be read. Use PNG or JPEG.";
    }
  }

  function save() {
    const result = tab === "draw" && canvas ? trimmed(canvas) : tab === "type" ? typedSignature() : null;
    if (result) onsave(result);
  }
</script>

<div class="stack" style="--stack-gap: var(--space-4)">
  <div class="segmented" role="tablist" aria-label="Signature method">
    {#each [["draw", "Draw"], ["type", "Type"], ["upload", "Upload"]] as [value, label]}
      <label class="segmented__option"><input type="radio" name="sig-tab" value={value} checked={tab === value} onchange={() => (tab = value as Tab)} /><span>{label}</span></label>
    {/each}
  </div>

  {#if tab !== "upload"}
    <fieldset class="inks">
      <legend class="visually-hidden">Ink colour</legend>
      {#each INKS as i}
        <label class="ink" title={i.label}><input type="radio" name="sig-ink" value={i.value} checked={ink === i.value} onchange={() => (ink = i.value)} /><span class="ink__swatch" style:background={i.value}></span><span class="visually-hidden">{i.label}</span></label>
      {/each}
    </fieldset>
  {/if}

  {#if tab === "draw"}
    <div class="pad">
      <canvas bind:this={canvas} class="pad__canvas" aria-label="Signature drawing area" onpointerdown={start} onpointermove={draw} onpointerup={end} onpointercancel={end}></canvas>
      <span class="pad__line" aria-hidden="true"></span>
      <button class="btn btn--quiet btn--sm pad__clear" type="button" onclick={clear} disabled={!drawn}>Clear</button>
    </div>
    <p class="field__help">Sign with a mouse, finger or stylus.</p>
  {:else if tab === "type"}
    <div class="field">
      <label class="field__label" for="sig-name">Your name</label>
      <input class="input" id="sig-name" bind:value={typed} autocomplete="name" />
    </div>
    <div class="faces">
      {#each FACES as f, i}
        <label class="face" class:face--on={typeface === i}>
          <input type="radio" name="sig-face" checked={typeface === i} onchange={() => (typeface = i)} />
          <span style="font: {f.css.startsWith('italic') ? f.css.replace('1em', '1.6em') : `1.6em ${f.css}`}; color: {ink}">{typed || "Your name"}</span>
          <span class="visually-hidden">{f.label}</span>
        </label>
      {/each}
    </div>
  {:else}
    <div class="field">
      <label class="field__label" for="sig-upload">Signature image</label>
      <input class="input" id="sig-upload" type="file" accept="image/png,image/jpeg,image/webp" onchange={upload} />
      <p class="field__help">A PNG with a transparent background looks best.</p>
      {#if uploadError}<p class="field__error">{uploadError}</p>{/if}
    </div>
  {/if}

  <div class="actions">
    {#if tab !== "upload"}
      <button class="btn btn--primary" type="button" onclick={save} disabled={tab === "draw" ? !drawn : !typed.trim()}>Use this signature</button>
    {/if}
    <button class="btn btn--quiet" type="button" onclick={oncancel}>Cancel</button>
  </div>
</div>

<style>
  .pad {
    position: relative;
    border-radius: var(--radius-md);
    overflow: hidden;
    border: var(--border-thin) solid var(--color-border);
    background: var(--color-document);
  }
  .pad__canvas {
    display: block;
    width: 100%;
    height: 11rem;
    touch-action: none;
    cursor: crosshair;
  }
  .pad__line {
    position: absolute;
    left: 8%;
    right: 8%;
    bottom: 28%;
    border-bottom: var(--border-thin) dashed var(--color-border);
    pointer-events: none;
  }
  .pad__clear {
    position: absolute;
    top: var(--space-1);
    right: var(--space-1);
  }
  .inks {
    display: flex;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    border: 0;
  }
  .ink {
    position: relative;
    cursor: pointer;
  }
  .ink input {
    position: absolute;
    opacity: 0;
  }
  .ink__swatch {
    display: block;
    width: 1.75rem;
    height: 1.75rem;
    border-radius: var(--radius-round);
    border: var(--border-thick) solid var(--color-surface);
    box-shadow: 0 0 0 1px var(--color-border);
  }
  .ink input:checked + .ink__swatch {
    box-shadow: 0 0 0 var(--border-thick) var(--color-brass);
  }
  .ink input:focus-visible + .ink__swatch {
    outline: var(--border-thick) solid var(--color-focus);
    outline-offset: 3px;
  }
  .faces {
    display: grid;
    gap: var(--space-2);
  }
  .face {
    position: relative;
    display: block;
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-md);
    border: var(--border-thin) solid var(--color-border);
    background: var(--color-document);
    cursor: pointer;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .face input {
    position: absolute;
    opacity: 0;
  }
  .face--on {
    border-color: var(--color-page-select);
    box-shadow: inset 0 0 0 1px var(--color-page-select);
  }
  .face:has(input:focus-visible) {
    outline: var(--border-thick) solid var(--color-focus);
    outline-offset: 2px;
  }
  .actions {
    display: flex;
    gap: var(--space-2);
  }
</style>
