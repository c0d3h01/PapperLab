// Interface checks: every control can be reached and clicked on phone,
// tablet and desktop, and nothing traps touch scrolling or covers controls.
//
//   npm run build && node tests/e2e/ui.mjs
//   BASE_URL=https://staging.example node tests/e2e/ui.mjs
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, devices } from "playwright";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const pdf = join(root, "testdata", "sample.pdf");
const REDUCED = process.env.REDUCED_MOTION === "1";
const DEVICES = {
  phone: { ...devices["iPhone 13"] },
  tablet: { viewport: { width: 820, height: 1180 }, hasTouch: true },
  desktop: { viewport: { width: 1440, height: 900 } },
};
const PAGES = ["/", "/tools/", "/tools/merge/", "/tools/organize/", "/studio/", "/about/", "/privacy/", "/terms/", "/security/", "/licenses/", "/changelog/", "/sponsor/"];

async function serve() {
  if (process.env.BASE_URL) return { base: process.env.BASE_URL.replace(/\/$/, ""), stop: () => {} };
  const port = 4331;
  const base = `http://localhost:${port}`;
  const child = spawn("npx", ["astro", "preview", "--port", String(port)], { cwd: root, stdio: "ignore", detached: true });
  const stop = () => {
    try {
      process.kill(-child.pid);
    } catch {}
  };
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(base)).ok) return { base, stop };
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  stop();
  throw new Error("astro preview did not start");
}

/** Interactive elements whose centre is covered by something else once scrolled into view. */
function blockedControls() {
  return (async () => {
    const sel = "a[href], button:not([disabled]), input:not([type=hidden]):not([type=file]):not([disabled]), select, textarea, summary";
    const blocked = [];
    for (const e of document.querySelectorAll(sel)) {
      const cs = getComputedStyle(e);
      const r0 = e.getBoundingClientRect();
      if (!r0.width || !r0.height || cs.visibility === "hidden" || cs.opacity === "0" || e.closest("dialog:not([open]), [hidden], .skip-link, .visually-hidden")) continue;
      e.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      // A link that wraps has a bounding box whose centre can fall between its
      // lines; aim at the middle of its first line box instead.
      const r = e.getClientRects()[0] ?? e.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue; // inside a horizontal scroller
      const hit = document.elementFromPoint(x, y);
      const ok = hit && (hit === e || e.contains(hit) || hit.closest("label")?.contains(e) || e.closest("label")?.contains(hit));
      if (!ok || cs.pointerEvents === "none") blocked.push(`${e.tagName.toLowerCase()} "${(e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 40)}" covered by ${hit ? `${hit.tagName.toLowerCase()}.${String(hit.className).split(" ")[0]}` : "nothing"}`);
    }
    return blocked;
  })();
}

/** Visible links and buttons inside `root` whose centre is covered (no scrolling). */
function coveredIn(rootSelector) {
  const root = document.querySelector(rootSelector);
  if (!root) return ["root missing"];
  const out = [];
  for (const e of root.querySelectorAll("a[href], button, summary")) {
    const cs = getComputedStyle(e);
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height || cs.visibility === "hidden") continue;
    if (e.tagName !== "SUMMARY" && e.closest("details:not([open])")) continue;
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    if (y > innerHeight || y < 0) continue; // below the fold of a scrolling panel
    const hit = document.elementFromPoint(x, y);
    if (!(hit && (hit === e || e.contains(hit)))) out.push(`"${e.textContent.trim().slice(0, 30)}" under ${hit ? `${hit.tagName.toLowerCase()}.${String(hit.className).split(" ")[0]}` : "nothing"}`);
  }
  return out;
}

/** The floating header: hover/click/keyboard panel on desktop, sheet below 64rem. */
async function checkHeader(page, base, device, check) {
  await page.goto(base + "/", { waitUntil: "networkidle" });
  await page.evaluate(() => scrollTo({ top: 700, behavior: "instant" }));
  await page.waitForTimeout(200);
  // The strip around the floating bar must pass clicks through to the page.
  const stripBlocks = await page.evaluate(() => {
    const h = document.querySelector("[data-header]").getBoundingClientRect();
    const bar = document.querySelector(".navbar").getBoundingClientRect();
    const points = [[2, h.top + 2], [innerWidth - 2, h.top + 2], [innerWidth / 2, bar.top - 2]].filter(([, y]) => y >= 0);
    return points.filter(([x, y]) => document.elementFromPoint(x, y)?.closest("[data-header]")).length;
  });
  check(`${device} header strip passes clicks through`, stripBlocks === 0, `${stripBlocks} point(s) blocked`);

  const desktop = await page.locator("[data-tools-trigger]").isVisible();
  if (desktop) {
    for (const [w, h] of [[1440, 900], [1100, 800]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.goto(base + "/", { waitUntil: "networkidle" });
      await page.hover("[data-tools-trigger]");
      const opened = await page.waitForSelector("#tools-panel[data-open]", { timeout: 1500 }).then(() => true, () => false);
      check(`${device} ${w}x${h} tools panel opens on hover`, opened);
      await page.waitForTimeout(250);
      const fits = await page.evaluate(() => document.querySelector("#tools-panel").getBoundingClientRect().bottom <= innerHeight);
      check(`${device} ${w}x${h} tools panel fits the screen`, fits);
      const covered = [];
      for (const tab of await page.locator("#tools-panel [role=tab]").all()) {
        await tab.click();
        covered.push(...(await page.evaluate(coveredIn, "#tools-panel")));
      }
      check(`${device} ${w}x${h} every tools panel link is clickable`, covered.length === 0, covered.slice(0, 3).join("; "));
      // Hover-open followed by a click must not snap it shut.
      await page.mouse.move(0, h - 5);
      await page.waitForSelector("#tools-panel:not([data-open])", { state: "attached", timeout: 1500 });
      await page.hover("[data-tools-trigger]");
      await page.waitForSelector("#tools-panel[data-open]");
      await page.click("[data-tools-trigger]");
      check(`${device} ${w}x${h} click after hover keeps the panel open`, await page.locator("#tools-panel[data-open]").count() === 1);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(base + "/", { waitUntil: "networkidle" });
    await page.focus("[data-tools-trigger]");
    await page.keyboard.press("ArrowDown");
    const kbd = await page.evaluate(() => document.querySelector("#tools-panel").hasAttribute("data-open") && document.activeElement?.getAttribute("role") === "tab");
    await page.keyboard.press("ArrowDown");
    const moved = await page.evaluate(() => document.activeElement?.id === "mega-tab-optimize" && document.querySelector("#mega-panel-optimize").hasAttribute("data-active"));
    await page.keyboard.press("Escape");
    const escaped = await page.evaluate(() => !document.querySelector("#tools-panel").hasAttribute("data-open") && document.activeElement?.hasAttribute("data-tools-trigger"));
    check(`${device} tools panel works from the keyboard`, kbd && moved && escaped, `open ${kbd}, arrows ${moved}, escape ${escaped}`);
    await page.click("[data-tools-trigger]");
    await page.mouse.click(20, 450); // empty gutter beside the hero
    check(`${device} an outside click closes the tools panel`, await page.locator("#tools-panel[data-open]").count() === 0);
  } else {
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    await page.locator("[data-sheet-trigger]").click();
    await page.waitForSelector("#mobile-menu[data-open]");
    await page.waitForTimeout(350);
    const box = await page.evaluate(() => {
      const r = document.querySelector("#mobile-menu").getBoundingClientRect();
      return { h: r.height, bottom: r.bottom, vh: innerHeight };
    });
    check(`${device} menu sheet opens full size on screen`, box.h > 300 && box.bottom <= box.vh, JSON.stringify(box));
    await page.locator('#mobile-menu details[data-group="convert"] summary').click();
    await page.waitForTimeout(350); // the category opens with a short animation
    const covered = await page.evaluate(coveredIn, "#mobile-menu");
    check(`${device} every visible menu sheet link is clickable`, covered.length === 0, covered.slice(0, 3).join("; "));
    await page.keyboard.press("Escape");
    const closed = await page.evaluate(() => !document.querySelector("#mobile-menu").hasAttribute("data-open") && document.documentElement.style.overflow === "");
    check(`${device} Escape closes the menu sheet and unlocks scrolling`, closed);
    await page.locator("[data-sheet-trigger]").click();
    await page.waitForSelector("#mobile-menu[data-open]");
    await page.waitForTimeout(350);
    const vp = page.viewportSize();
    await page.mouse.click(vp.width / 2, vp.height - 4);
    check(`${device} tapping outside closes the menu sheet`, await page.locator("#mobile-menu[data-open]").count() === 0);
  }
}

/** The search panel: grouped results, category filter, keyboard, and a clean close. */
async function checkSearch(page, base, device, check) {
  await page.goto(`${base}/`, { waitUntil: "networkidle" });
  await page.keyboard.press("/");
  await page.waitForSelector("dialog.palette[open] .palette__item", { timeout: 5000 });
  await page.keyboard.type("word");
  await page.waitForTimeout(150);
  const words = await page.$$eval(".palette__item .palette__name", (els) => els.map((e) => e.textContent.trim()));
  check(`${device} search finds tools by name`, words.includes("PDF to Word") && words.includes("Word to PDF") && !words.includes("Protect PDF"), words.slice(0, 6).join(", "));
  await page.locator('.palette__filter[data-group="security"]').click();
  await page.locator(".palette__input").fill("");
  await page.waitForTimeout(150);
  const groups = await page.$$eval(".palette__item", (els) => [...new Set(els.map((e) => e.dataset.group))]);
  check(`${device} search filters by category`, groups.length === 1 && groups[0] === "security", groups.join(","));
  if (await page.locator(".palette__preview").isVisible()) {
    const same = await page.evaluate(() => document.querySelector(".preview__name")?.textContent === document.querySelector('.palette__item[aria-selected="true"] .palette__name')?.textContent);
    check(`${device} search preview follows the selection`, same);
  }
  await page.keyboard.press("ArrowDown");
  const target = await page.$eval('.palette__item[aria-selected="true"]', (e) => e.getAttribute("href"));
  await Promise.all([page.waitForURL((u) => u.pathname === target, { timeout: 5000 }), page.keyboard.press("Enter")]);
  check(`${device} Enter opens the selected result`, new URL(page.url()).pathname === target, target);

  if (await page.locator("[data-tools-trigger]").isVisible()) {
    await page.click("[data-tools-trigger]");
    await page.keyboard.press("/");
    await page.waitForSelector("dialog.palette[open]");
    const closed = await page.locator("#tools-panel[data-open]").count();
    check(`${device} opening search closes the tools panel`, closed === 0);
    await page.keyboard.press("Escape");
  }
}

async function touchSwipe(page, cdp, x, y, distance = 250) {
  const before = await page.evaluate(() => scrollY);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let i = 1; i <= 10; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - (i * distance) / 10 }] });
    await page.waitForTimeout(16);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(600);
  return (await page.evaluate(() => scrollY)) - before;
}

async function main() {
  const { base, stop } = await serve();
  const browser = await chromium.launch();
  const failures = [];
  const check = (name, ok, detail = "") => {
    console.log(`${ok ? "✓" : "✗"} ${name}${detail ? `  ${detail}` : ""}`);
    if (!ok) failures.push(name);
  };
  try {
    for (const [device, options] of Object.entries(DEVICES)) {
      const context = await browser.newContext({ ...options, reducedMotion: REDUCED ? "reduce" : "no-preference" });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));

      for (const path of PAGES) {
        const res = await page.goto(base + path, { waitUntil: "networkidle" });
        if (!res?.ok()) {
          check(`${device} ${path} loads`, false, `HTTP ${res?.status()}`);
          continue;
        }
        const blocked = await page.evaluate(blockedControls);
        check(`${device} ${path} every control is clickable`, blocked.length === 0, blocked.slice(0, 3).join("; "));
      }

      await checkHeader(page, base, device, check);
      await checkSearch(page, base, device, check);

      // The search palette closes cleanly and leaves the page usable.
      await page.goto(`${base}/tools/`, { waitUntil: "networkidle" });
      await page.locator("[data-palette]:visible").first().click();
      await page.waitForSelector("dialog.palette[open]");
      await page.keyboard.press("Escape");
      const paletteClosed = await page.evaluate(() => !document.querySelector("dialog.palette")?.open);
      const stillUsable = (await page.evaluate(blockedControls)).length === 0;
      check(`${device} palette closes and the page stays usable`, paletteClosed && stillUsable);

      // A loaded Studio: controls stay clickable while a toast is showing.
      await page.goto(`${base}/tools/sign/`, { waitUntil: "networkidle" });
      await page.locator(".dropzone input[type=file]").first().setInputFiles(pdf);
      await page.waitForSelector(".frame");
      // Below 72rem the options live in a panel behind the dock's Options button.
      const optionsButton = page.locator(".dock__options");
      if (await optionsButton.isVisible()) {
        await optionsButton.click();
        await page.waitForTimeout(400);
        const onScreen = await page.evaluate(() => {
          const r = document.querySelector(".inspector").getBoundingClientRect();
          return r.left >= 0 && r.right <= innerWidth + 1 && r.top < innerHeight;
        });
        check(`${device} Studio options panel opens on screen`, onScreen);
      }
      await page.getByRole("button", { name: "Create your signature" }).click();
      await page.locator("dialog .segmented__option", { hasText: "Type" }).click();
      await page.locator("#sig-name").fill("Ada Lovelace");
      await page.getByRole("button", { name: "Use this signature" }).click();
      await page.waitForSelector(".toast");
      await page.waitForFunction(() => !document.querySelector(".inspector--open"));
      await page.waitForTimeout(400); // the options panel slides away
      await page.evaluate(() => document.querySelector(".frame")?.scrollIntoView({ block: "start", behavior: "instant" }));
      const dockBlocked = await page.evaluate(() =>
        [...document.querySelectorAll(".dock button, .bar button")]
          .filter((b) => {
            const r = b.getBoundingClientRect();
            return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight;
          })
          .filter((b) => {
            const r = b.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            // A toast may sit over a control while it shows; nothing else may.
            return !(hit && (b.contains(hit) || hit.closest(".toast")));
          })
          .map((b) => {
            const r = b.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return `${b.getAttribute("aria-label") || b.textContent.trim()} (under ${hit ? `${hit.tagName.toLowerCase()}.${String(hit.className).split(" ")[0]}` : "nothing"})`;
          }),
      );
      check(`${device} Studio controls stay clickable after placing a signature`, dockBlocked.length === 0, dockBlocked.join(", "));

      // Touch: a swipe that starts on a document page scrolls the page.
      if (options.hasTouch || options.isMobile) {
        await page.goto(`${base}/tools/edit/`, { waitUntil: "networkidle" });
        await page.locator(".dropzone input[type=file]").first().setInputFiles(pdf);
        await page.waitForSelector(".frame canvas");
        const cdp = await context.newCDPSession(page);
        const desk = await page.locator(".desk").boundingBox();
        const vh = page.viewportSize().height;
        const y = Math.round(Math.min(desk.y + 120, vh - 220));
        const moved = await touchSwipe(page, cdp, Math.round(desk.x + desk.width / 2), y);
        const deskScrolled = await page.evaluate(() => document.querySelector(".desk")?.scrollTop ?? 0);
        check(`${device} swiping on a Studio page scrolls`, moved > 50 || deskScrolled > 50, `page moved ${moved}px, desk ${deskScrolled}px`);
      }

      check(`${device} no page errors`, errors.length === 0, errors[0]?.slice(0, 160));
      await context.close();
    }
  } finally {
    await browser.close();
    stop();
  }
  if (REDUCED) console.log("(run with reduced motion)");
  console.log(failures.length ? `\n${failures.length} UI check(s) failed` : "\nAll UI checks passed");
  process.exit(failures.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
