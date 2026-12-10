// Renders the app icons and the social preview image from public/favicon.svg
// and a live build of the site. Run after `npm run build`:
//   node scripts/assets.mjs
// It starts `astro preview`, captures the Studio with a sample document, and
// writes public/{icon-192,icon-512,icon-maskable-512,apple-touch-icon,og}.png
// and the homepage screenshots in src/assets/screens/.
import { spawn, spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { PDFDocument, StandardFonts, rgb } from "@cantoo/pdf-lib";

const root = new URL("..", import.meta.url).pathname;
const out = (name) => new URL(`../public/${name}`, import.meta.url).pathname;
const INK = "#111827";
const TILE = "#cc8800";
const DESK = "#faf5eb";
const MARKER = "#cc8800";

const mark = await readFile(out("favicon.svg"), "utf8");
const inner = mark.replace(/^<svg[^>]*>|<\/svg>\s*$/g, "").replace(/<rect[^>]*\/>/, "");

async function samplePdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.09, 0.09, 0.11);
  const grey = rgb(0.35, 0.35, 0.38);
  const text = (page, lines, y, size = 13) => lines.forEach((line, i) => page.drawText(line, { x: 60, y: y - i * size * 1.7, size, font }));
  const bars = (page, y, heights) => {
    page.drawRectangle({ x: 60, y, width: 475, height: 150, color: rgb(0.95, 0.95, 0.96) });
    heights.forEach((h, i) => page.drawRectangle({ x: 90 + i * 88, y: y + 15, width: 48, height: 120 * h, color: ink }));
  };
  let page = doc.addPage([595, 842]);
  page.drawText("Quarterly field report", { x: 60, y: 760, size: 24, font: bold });
  page.drawText("Prepared for the operations review, Q3", { x: 60, y: 732, size: 12, font, color: grey });
  text(page, ["Response times improved by roughly eighteen percent after the", "workflow update. Sites that adopted the new intake form closed", "tickets a day sooner on average, and repeat visits fell.", "", "Two regions still route paper forms by post. Scanning them at", "the depot and filing the PDFs the same day removes the delay."], 680);
  bars(page, 380, [0.42, 0.66, 0.55, 0.8, 0.71]);
  page = doc.addPage([595, 842]);
  page.drawText("1. Sites", { x: 60, y: 760, size: 18, font: bold });
  ["North depot      412   3.1 days", "Harbour office   288   2.4 days", "East valley      356   2.9 days", "Central          530   2.2 days", "Southern line    199   3.6 days"].forEach((row, i) => {
    page.drawRectangle({ x: 60, y: 700 - i * 34, width: 475, height: 30, color: i % 2 ? rgb(1, 1, 1) : rgb(0.96, 0.96, 0.97) });
    page.drawText(row, { x: 72, y: 710 - i * 34, size: 12, font });
  });
  text(page, ["The pilot reached twelve regional offices in the first quarter.", "Central and Harbour adopted the intake form in week two."], 480, 12);
  page = doc.addPage([595, 842]);
  page.drawText("2. Turnaround", { x: 60, y: 760, size: 18, font: bold });
  bars(page, 560, [0.8, 0.72, 0.6, 0.52, 0.44]);
  text(page, ["The next phase will focus on measurable turnaround times,", "starting with the two regions that still post paper forms."], 500, 12);
  page = doc.addPage([595, 842]);
  page.drawText("3. Next steps", { x: 60, y: 760, size: 18, font: bold });
  text(page, ["- Scan paper forms at the depot on the day they arrive.", "- Retire the legacy intake spreadsheet by the end of Q4.", "- Report turnaround weekly instead of monthly."], 710, 12);
  return Buffer.from(await doc.save());
}

// Same approach as the e2e runner: astro keeps one preview server per
// project, started in the background and stopped with `astro preview stop`.
async function serve(port) {
  const base = `http://localhost:${port}`;
  const stop = () => spawnSync("npx", ["astro", "preview", "stop"], { cwd: root, stdio: "ignore" });
  stop();
  spawn("npx", ["astro", "preview", "--port", String(port)], { cwd: root, stdio: "ignore" });
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(base)).ok) return { base, stop };
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  stop();
  throw new Error("astro preview did not start");
}

const browser = await chromium.launch();

// ---- Icons --------------------------------------------------------------
async function icon(file, size, { bleed = false } = {}) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  // Maskable icons keep the mark inside the central 80% safe zone on a
  // full-bleed ink square; the others use the rounded tile as drawn.
  const svg = bleed
    ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${TILE}"/><g transform="translate(6.4 6.4) scale(0.8)">${inner}</g></svg>`
    : mark;
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  await page.screenshot({ path: out(file), omitBackground: !bleed });
  await page.close();
}
await icon("icon-192.png", 192);
await icon("icon-512.png", 512);
await icon("icon-maskable-512.png", 512, { bleed: true });
// Apple draws its own rounded corners and shows transparency as black.
{
  const page = await browser.newPage({ viewport: { width: 180, height: 180 } });
  await page.setContent(`<style>html,body{margin:0}svg{display:block;width:180px;height:180px}</style><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${TILE}"/><g transform="translate(3.2 3.2) scale(0.9)">${inner}</g></svg>`);
  await page.screenshot({ path: out("apple-touch-icon.png") });
  await page.close();
}

// ---- Product screenshots and social preview ------------------------------
const screen = (name) => new URL(`../src/assets/screens/${name}`, import.meta.url).pathname;
const { base, stop } = await serve(4455);
try {
  const pdf = await samplePdf();
  // The homepage shots: 1280×800 at 1.25×, so 1600×1000 files.
  async function shotOf(path, name, act) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.25, colorScheme: "light", reducedMotion: "reduce" });
    const page = await ctx.newPage();
    await page.addInitScript(() => localStorage.setItem("paperlab-theme", "light"));
    // Ask a PDF needs the AI service; answer from a fixed transcript instead.
    await page.route("**/api/health", (r) => r.fulfill({ json: { ok: true, features: { ai: true, urlCapture: true } } }));
    await page.route("**/api/ai/chat", (r) =>
      r.fulfill({
        headers: { "content-type": "text/event-stream" },
        body: ["Response times improved by roughly **eighteen percent** after the workflow update [p. 1]. ", "The report adds that the pilot reached twelve regional offices in the first quarter, ", "and that the next phase will focus on measurable turnaround times [p. 2, p. 3]."].map((t) => `data: ${JSON.stringify({ response: t })}\n\n`).join("") + "data: [DONE]\n\n",
      }),
    );
    await page.goto(`${base}${path}`, { waitUntil: "networkidle" });
    await page.setInputFiles("input[type=file]", { name: "field-report.pdf", mimeType: "application/pdf", buffer: pdf });
    await page.waitForTimeout(2000);
    await act?.(page);
    await page.mouse.move(0, 0);
    await page.waitForTimeout(600);
    await page.screenshot({ path: screen(name) });
    await ctx.close();
  }
  async function drag(page, tool, from, to) {
    await page.getByRole("button", { name: tool, exact: true }).click();
    const box = await page.locator(".layer").first().boundingBox();
    await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1]);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 8 });
    await page.mouse.up();
  }
  await shotOf("/tools/edit/", "studio-edit.png", async (page) => {
    await drag(page, "Highlight", [0.09, 0.176], [0.86, 0.199]);
    await drag(page, "Rectangle", [0.085, 0.062], [0.52, 0.108]);
    await drag(page, "Arrow", [0.76, 0.082], [0.55, 0.085]);
    await page.getByRole("button", { name: "Text", exact: true }).click();
    const box = await page.locator(".layer").first().boundingBox();
    await page.mouse.click(box.x + box.width * 0.77, box.y + box.height * 0.072);
    await page.locator("textarea.text-mark--editing").fill("Approved for release");
    await page.getByRole("button", { name: "Select and move", exact: true }).click();
  });
  await shotOf("/tools/organize/", "organize.png");
  await shotOf("/tools/ask-pdf/", "chat.png", async (page) => {
    await page.waitForTimeout(1500);
    await page.getByPlaceholder(/Ask about this document/).fill("How much did response times improve?");
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await page.waitForTimeout(1500);
  });

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, colorScheme: "light" });
  const page = await ctx.newPage();
  await page.addInitScript(() => localStorage.setItem("paperlab-theme", "light"));
  await page.goto(`${base}/studio/`, { waitUntil: "networkidle" });
  await page.setInputFiles(".dropzone input[type=file]", { name: "field-report.pdf", mimeType: "application/pdf", buffer: pdf });
  await page.waitForTimeout(2500);
  const shot = (await page.screenshot()).toString("base64");
  await ctx.close();

  const og = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  // A blank page, not the site: the site's content security policy would
  // block this inline markup. Fonts are inlined, since a blank page cannot
  // fetch them from the preview server across origins.
  const fonts = Object.fromEntries(await Promise.all(["chakra-petch-latin-500-normal", "chakra-petch-latin-700-normal", "jetbrains-mono-latin-wght-normal"].map(async (f) => [`${f}.woff2`, (await readFile(out(`fonts/${f}.woff2`))).toString("base64")])));
  const font = (f) => `url(data:font/woff2;base64,${fonts[f]}) format("woff2")`;
  await og.setContent(`<!doctype html><html><head><style>
  @font-face{font-family:"Chakra Petch";font-weight:500;font-display:block;src:${font("chakra-petch-latin-500-normal.woff2")}}
  @font-face{font-family:"Chakra Petch";font-weight:700;font-display:block;src:${font("chakra-petch-latin-700-normal.woff2")}}
  @font-face{font-family:"JetBrains Mono";font-weight:100 800;font-display:block;src:${font("jetbrains-mono-latin-wght-normal.woff2")}}
</style></head>
<body style="margin:0">
<div class="og">
  <div class="og__copy">
    <div class="og__brand"><svg viewBox="0 0 64 64" width="48" height="48">${mark.replace(/^<svg[^>]*>|<\/svg>\s*$/g, "")}</svg><span>PaperLab</span></div>
    <h1>PDF tools that never upload your files</h1>
    <p>Merge, compress, edit, sign and redact in your browser. Free and open source.</p>
    <ul><li>41 tools</li><li>No account</li><li>Apache 2.0</li></ul>
  </div>
  <div class="og__shot"><i></i><i></i><img src="data:image/png;base64,${shot}" alt=""><b class="tape"></b><b class="note">nothing<br>uploaded</b></div>
</div>
<style>
  .og{box-sizing:border-box;width:1200px;height:630px;display:grid;grid-template-columns:580px 1fr;gap:40px;padding:64px 0 64px 72px;background-color:${DESK};background-image:linear-gradient(rgb(197 82 33/.08) 1px,transparent 1px),linear-gradient(90deg,rgb(197 82 33/.08) 1px,transparent 1px);background-size:24px 24px;overflow:hidden;font-family:"Chakra Petch",system-ui,sans-serif;color:${INK}}
  .og__copy{display:grid;align-content:space-between}
  .og__brand{display:flex;align-items:center;gap:14px;font-size:30px;font-weight:650;letter-spacing:-0.02em}
  h1{margin:0;font-size:64px;line-height:0.98;font-weight:700;letter-spacing:-0.03em;text-wrap:balance}
  p{margin:18px 0 0;font-size:25px;line-height:1.4;color:#3c3c43;max-width:28ch}
  ul{display:flex;gap:10px;margin:0;padding:0;list-style:none}
  li{padding:10px 18px;border-radius:999px;background:#fff;box-shadow:0 0 0 1px rgb(23 23 27/.12),0 1px 2px rgb(23 23 27/.06);font-size:21px;font-weight:600}
  .og__shot{position:relative;align-self:center}
  .og__shot img,.og__shot i{position:absolute;left:0;top:0;width:880px;height:550px;border-radius:14px;background:#fff}
  .og__shot img{position:relative;display:block;box-shadow:0 0 0 1px rgb(23 23 27/.08),0 4px 8px -4px rgb(23 23 27/.08),0 30px 60px -20px rgb(23 23 27/.3)}
  .og__shot i{box-shadow:0 0 0 1px rgb(23 23 27/.08),0 1px 3px rgb(23 23 27/.06)}
  .og__shot i:nth-child(1){transform:rotate(-2.2deg) translate(-8px,10px)}
  .og__shot i:nth-child(2){transform:rotate(1.4deg) translate(8px,6px)}
  .og__shot .tape{position:absolute;left:-26px;top:-6px;width:110px;height:28px;background:rgb(204 136 0/.45);transform:rotate(-32deg)}
  .og__shot .note{position:absolute;left:-40px;bottom:40px;padding:12px 18px;background:${MARKER};box-shadow:0 12px 20px -12px rgb(23 23 27/.4);font:600 18px/1.35 "JetBrains Mono",monospace;letter-spacing:.08em;text-transform:uppercase;color:${INK};transform:rotate(-5deg)}
</style></body></html>`);
  await og.evaluate(() => Promise.all(["700 64px 'Chakra Petch'", "500 21px 'Chakra Petch'", "600 18px 'JetBrains Mono'"].map((f) => document.fonts.load(f))));
  await og.waitForTimeout(300);
  await og.screenshot({ path: out("og.png") });
} finally {
  stop();
  await browser.close();
}
console.log("Wrote icons, screenshots and og.png");
