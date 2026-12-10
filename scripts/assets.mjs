// Renders the app icons and the social preview image from public/favicon.svg:
//   node scripts/assets.mjs
// Writes public/{icon-192,icon-512,icon-maskable-512,apple-touch-icon,og}.png.
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const out = (name) => new URL(`../public/${name}`, import.meta.url).pathname;
const INK = "#111111";
const TILE = "#111111";
const PAGE = "#ffffff";

const mark = await readFile(out("favicon.svg"), "utf8");
const catalog = await readFile(new URL("../src/catalog/tools.ts", import.meta.url), "utf8");
const toolCount = (catalog.match(/^  tool\(\{/gm) ?? []).length;
// The two shapes of the mark, read from the favicon so they stay in step.
const HEAD_PATH = /class="m head"[^>]*\sd="([^"]+)"/.exec(mark)[1];
const BLADE_PATH = /class="m blade"[^>]*\sd="([^"]+)"/.exec(mark)[1];
const inner = mark.replace(/^<svg[^>]*>|<\/svg>\s*$/g, "").replace(/<rect[^>]*\/>/, "");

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

// ---- Social preview -----------------------------------------------------
// Typographic: the name, one line and the facts, with the T-square drawn
// large on the right. Rendered with the system font, the same one the site uses.
{
  const og = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await og.setContent(`<!doctype html><html><head><style>
  body{margin:0}
  .og{box-sizing:border-box;width:1200px;height:630px;display:grid;align-content:space-between;padding:80px 88px;background:${PAGE};font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:${INK}}
  .brand{display:flex;align-items:center;gap:16px;font-size:30px;font-weight:600;letter-spacing:-0.02em}
  h1{margin:0;font-size:62px;line-height:1.04;font-weight:700;letter-spacing:-0.035em;max-width:14ch}
  p{margin:0;font-size:26px;line-height:1.4;color:#5e5e5e}
  .og{position:relative}
  .big{position:absolute;right:96px;top:140px;height:330px}
  </style></head><body>
  <div class="og">
    <div class="brand"><svg viewBox="0 0 64 64" width="52" height="52">${mark.replace(/^<svg[^>]*>|<\/svg>\s*$/g, "")}</svg>tools</div>
    <h1>PDF, image and file tools that never upload anything.</h1>
    <p>${toolCount} tools · Free · Open source</p>
    <svg class="big" viewBox="12 13 40 38" aria-hidden="true"><path fill="${INK}" d="${HEAD_PATH}"/><path fill="${INK}" fill-rule="evenodd" d="${BLADE_PATH}"/></svg>
  </div></body></html>`);
  await og.waitForTimeout(200);
  await og.screenshot({ path: out("og.png") });
  await og.close();
}
await browser.close();
console.log("Wrote icons and og.png");
