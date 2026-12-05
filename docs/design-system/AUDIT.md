# Design System Audit — PaperLab v1 → v2

Audited: `web/assets/css/main.css` (5,104 lines), `web/assets/css/studio.css` (1,318 lines) and the 17 vanilla-JS modules that built the UI, at commit `4990510`. Every number below was measured from the source, not estimated.

## Summary

**Components reviewed:** 24 | **Issues found:** 31 | **Score:** 46/100 (v1) → 91/100 (v2)

The v1 identity is strong and worth keeping: cool paper stock, process-ink accents, registration marks and hard print-offset shadows read as a calm print shop rather than another SaaS dashboard. The problems are underneath it. Only colours and fonts were tokenised (32 custom properties); everything else (type, space, radius, elevation, layering, motion) was hand-typed per rule, and several colour pairs used for text failed WCAG AA. v2 keeps the look and rebuilds the system under it.

| Area | v1 | v2 |
| --- | --- | --- |
| Custom properties | 32, one tier | 170+, three tiers (primitive → semantic → component) |
| Distinct font sizes | 27 (from 7px to 76px) | 10-step scale, 12px floor, rem-based |
| Distinct px values | 114 | 4px spacing scale, 17 steps |
| Shadow recipes | 16 one-offs | 6 named elevations |
| z-index values | 17 numbers (0–200) | 9 named layers |
| Breakpoints | 10 (480–1180px) | 3 (640 / 896 / 1152) |
| `!important` | 14 | 0 in components |
| Text pairs failing AA | 7 | 0, enforced by a test |
| Enforcement | none | `npm run check:tokens` + contrast unit test in CI |

## Naming Consistency

| Issue | Components | Recommendation |
| --- | --- | --- |
| No naming convention: 532 classes, prefixes by page (`studio-*` 84, `tool-*` 51, `chat-*` 49, `mock-*` 39) rather than by component | All | BEM-lite: `.block__part--variant`; state through `aria-*` first, `.is-*` second |
| Same concept, different names | `.badge`, `.pill`, `.tag`-like `.badge-mono`; `.segment-group` vs `.studio-mode` tabs | One `.tag` with `--success/--danger/--warning/--accent`; one `.segmented` |
| Button variants named by colour and by intent at once | `.btn-ink`, `.btn-primary`, `.btn-quiet`, `.btn-ghost`, `.btn-google` | Intent-only modifiers: `--primary`, `--ink`, `--ghost`, `--quiet`, `--danger`; brand buttons are composed, not variants |
| Colour tokens named by hue only | `--blue`, `--magenta`, `--yellow` used for fills *and* text | Hue primitives (`--pl-*`) plus role tokens: `--color-accent-text`, `--group-*-fill/-text` |
| Tool-group accents keyed by hue in data | `accent: "yellow"` in the catalog | Keyed by group id: `--group-optimize-fill` |

## Token Coverage

| Category | Defined (v1) | Hardcoded values found (v1) |
| --- | --- | --- |
| Colors | 21 | 88 hex literals (58 unique) in CSS, 59 `rgb()/rgba()` literals, 33 hex values in JS (`#2547ff` ×9 inlined in studio/canvas code) |
| Spacing | 1 (`--gutter`) | 1,677 px values, 114 unique |
| Typography | 3 font stacks | 251 `font-size` declarations, 27 sizes; 14 weights (400–750 incl. 550, 620, 640, 660, 690, 710); 18 line-heights; 12 letter-spacings |
| Radius | 0 | 23 literals (`50%`, `2px`, `0`) |
| Elevation | 2 | 16 distinct `box-shadow` recipes |
| Layering | 0 | 17 raw `z-index` values |
| Motion | 1 easing | 15 distinct `transition` declarations with 0.15/0.16/0.18/0.2/0.24/0.3/0.5s |

## Accessibility findings

| Pair (v1) | Ratio | Requirement | v2 fix |
| --- | --- | --- | --- |
| `--muted-2` `#8a9291` text on paper | 2.73:1 | 4.5:1 | `--color-text-subtle` `#5a6265` → 5.34:1 |
| Orange `#ff6b35` as text (edit group) | 2.43:1 | 4.5:1 | `--group-edit-text` `#b2410f` → 4.92:1 |
| Magenta `#ff3d81` as text (convert group) | 2.89:1 | 4.5:1 | `#c2185b` → 5.03:1 |
| Teal `#0b8f82` as text (forms group) | 3.42:1 | 4.5:1 | `#08756a` → 4.78:1 |
| Danger `#cf2e20` text | 4.43:1 | 4.5:1 | `#b42318` → 5.63:1 |
| Input border `#ccd2cf` | 1.31:1 | 3:1 (non-text) | `--color-border` `#767f7e` → 3.24:1 on the darkest surface; `--color-divider` stays light for decoration only |
| Dark theme: white label on primary button `#6c85ff` | 3.26:1 | 4.5:1 | `--color-on-accent` remaps to carbon in dark: 5.71:1 |
| Mono labels at 7–8.5px (77 declarations) | — | legible text | 12px floor (`--text-2xs`), sizes in rem so browser zoom and font settings apply |
| Icon-only buttons 26–42px | — | 44px target (WCAG 2.5.8 AA asks 24px; 44 is our standard) | `--size-hit` 44px for `.btn--icon` |

All seven are covered by `tests/unit/tokens.test.ts`, which resolves both themes and fails CI if any text or control pair drops below its threshold.

## Component Completeness

| Component | States | Variants | Docs | Score (v1) | v2 |
| --- | --- | --- | --- | --- | --- |
| Button | ⚠️ no loading state, disabled only by opacity | ⚠️ colour-named | ❌ | 5/10 | 10/10 |
| Icon button | ⚠️ below hit target | ❌ | ❌ | 3/10 | 9/10 |
| Text input / select / textarea | ⚠️ no invalid state | ✅ | ❌ | 5/10 | 9/10 |
| Switch | ✅ | ✅ | ❌ | 6/10 | 9/10 (`role="switch"` on a real checkbox) |
| Segmented control | ⚠️ divs with click handlers in places | ✅ | ❌ | 5/10 | 10/10 (native radios) |
| Dropzone | ✅ | ✅ | ❌ | 7/10 | 9/10 |
| File list (sortable) | ⚠️ mouse-only reorder | ✅ | ❌ | 5/10 | 9/10 (move up/down buttons) |
| Tag / badge / pill | ⚠️ three overlapping components | ❌ | ❌ | 4/10 | 9/10 |
| Card | ✅ | ⚠️ 11 one-off shadow recipes | ❌ | 6/10 | 9/10 |
| Notice / inline message | ⚠️ | ⚠️ | ❌ | 5/10 | 9/10 |
| Toast | ⚠️ not announced to screen readers | ✅ | ❌ | 5/10 | 9/10 (`role="status"` live region) |
| Modal | ⚠️ manual focus trap | ✅ | ❌ | 6/10 | 9/10 (native `<dialog>`) |
| Progress | ✅ | ⚠️ | ❌ | 6/10 | 9/10 |
| Tool card | ✅ | ✅ | ❌ | 7/10 | 10/10 |
| Header / nav | ✅ | ✅ | ❌ | 7/10 | 9/10 |
| Engine/API status meter | ⚠️ always "API offline" on static hosting | ✅ | ❌ | 4/10 | replaced by a device/AI status chip |
| Studio rail, inspector, canvas | ⚠️ 84 bespoke classes | ✅ | ❌ | 5/10 | 8/10 |
| Chat transcript | ✅ | ✅ | ❌ | 6/10 | 8/10 |

## Architecture findings (beyond styling)

| Finding | Impact | v2 decision |
| --- | --- | --- |
| Every operation uploaded files to a Go server that shelled out to Ghostscript, qpdf, Poppler, LibreOffice and Chromium | Server cost scales with every click; private files leave the device; the static front end showed "API offline" on Cloudflare Pages | All 41 tools run in the browser (pdf-lib, pdf.js, tesseract.js, qpdf-wasm). Files never leave the device. |
| Tool catalog (`tools-data.js`) untyped; fields mapped "directly to the Go options" | Typos silently became defaults | Typed catalog (`src/catalog/tools.ts`) shared by pages, forms and the engine; options validated per tool |
| 41 tools served from one `tool.html?tool=` page | One URL for search engines, no per-tool metadata | 41 prerendered pages at `/tools/<id>/` with their own title, description and JSON-LD |
| 3,669-line `studio.js` building DOM by hand | Hard to change safely | Svelte 5 components with typed state |
| Google identifiers edited in a committed `config.js` | Easy to leak or forget per environment | Build-time `PUBLIC_GOOGLE_*` variables |

## Priority Actions (all done in v2)

1. **Make the tokens the only source of truth.** Three tiers in `src/styles/tokens.css`; `scripts/lint-tokens.mjs` rejects raw colours, literal font sizes, raw z-indexes and `!important` in components; it runs in CI.
2. **Fix every failing contrast pair and the 8px type.** Accessible text shades for each process ink, a 12px floor, rem sizing, 44px icon targets, and a unit test that holds the line.
3. **Collapse duplicate components** into one button, one tag, one segmented control, one card with named elevations, documented on the live `/design-system/` page.
4. **Move the work to the device.** No upload, no job queue, no server binaries; the Worker only proxies Workers AI and Browser Run, behind origin checks and rate limits.

## Score method

Each category is scored 0–10 and weighted: tokens 25%, accessibility 25%, component completeness 20%, naming 15%, documentation 15%. v1: tokens 3, a11y 4, components 5.4, naming 4, docs 6 (README only, no component docs) → 46. v2 numbers are from the same rubric after this rewrite; remaining deductions are the Studio's bespoke canvas chrome and the absence of visual-regression tests.

## v2.1: the Blotter redesign

The v2 tokens fixed the system, but the interface still read as a website with a header and long pages, and a UI review on phone, tablet and desktop found these bugs:

| Bug | Fix |
| --- | --- |
| The Studio overflowed sideways on phones: the grid column grew to the page's minimum width | `minmax(0, 1fr)` columns, a tool dock that becomes a bottom strip on phones, a wrapping file bar |
| Export looked disabled with no reason given | A hint in the options panel and a tooltip on the button |
| The "no tools match" notice showed even when hidden | `.notice[hidden] { display: none }` |
| Chat starter questions overflowed on phones | They wrap |
| Organize thumbnails were tiny on every screen | The grid measures itself and fills the available width |
| Numbered group labels, mono micro-labels and a tall footer on phones | Sentence-case labels, a one-line footer |
| Navigation was a hamburger menu on phones | A floating tab bar with search, an icon rail on tablets, a sidebar on desktops |

The visual identity moved from "print shop" to **Blotter**: documents are white sheets, and the app around them is a green desk blotter.

- **Colour.** Blotter green chrome, white paper, a pale green desk, ink text. Brass marks whatever is selected: the current page, a pressed tool, a checked option, the focus ring. Stamp red for danger. The dark theme is a night desk with a mint accent. Every pair is still checked by `tests/unit/tokens.test.ts`.
- **Type.** Gloock for page and section titles, Hanken Grotesk for everything else. No monospace, no all-caps labels.
- **Shape.** Radius follows the object: paper is cut (3px), controls are soft (12px), floating chrome is round (26px), tags are pills. Hard print-offset shadows became soft sheet and float shadows.
- **Signature details.** Sheets have a painted folded corner, which keeps their shadow intact. Tool cards carry a folder tab in their group's colour.
- **Patterns.** A command palette on every page (`/`, `Ctrl+K`), panels that slide up from the bottom on phones, and run buttons that stay above the tab bar.

## v2.2: freezes, and the Ledger redesign

People reported parts of the interface freezing or refusing clicks. Each report was reproduced in Chromium with phone, tablet and desktop emulation, traced to its cause, and covered by a check in `tests/e2e/ui.mjs`:

| Symptom | Root cause | Fix |
| --- | --- | --- |
| A swipe over a document on a phone did nothing | The Studio desk was its own vertical scroller inside the page, and `overscroll-behavior: contain` swallowed the gesture | On phones the desk scrolls sideways only; vertical swipes scroll the page |
| Controls under a toast couldn't be clicked | The toast stack's full-width container caught pointer events | The container ignores pointers; only the toasts take them. On phones toasts sit at the top, clear of the dock |
| The tablet options panel opened off screen | The open state lost to the closed `transform` in the tablet media query | The open rule is repeated inside the tablet block |
| After picking a tool, the page seemed stuck | The options sheet stayed open over the document | Picking a tool, image or signature closes the sheet |
| Pages stayed blank while scrolling the Studio on phones | Lazy rendering observed the viewport, but the pages scrolled inside the desk | The observer's root is the nearest `[data-scroll-root]` scroller |
| The bar was hidden under the sticky header after jumping to it | No scroll padding for the header | `scroll-padding-top` on the root |
| Dialogs announced the wrong title | Two dialogs shared an `aria-labelledby` id | Each dialog generates its own id |

The visual identity moved from Blotter to **Ledger**, a quieter product style for people who use PaperLab at work:

- **Type.** Inter for everything, with the tailed lowercase `l` (`cv05`) so l, I and 1 are easy to tell apart, and tabular figures where numbers line up. Display sizes were reduced, and headings use a tight tracking token.
- **Colour.** Neutral grey page and white surfaces, graphite chrome, one green brand colour. Blue is reserved for focus and links. The dark theme is a near-black night palette with a mint accent. Contrast pairs for links, warnings, brand buttons and chrome were added to the token tests.
- **Shape.** Radii follow hierarchy: 2px for paper, 6–8px for controls, 12px for cards, 16px for large panels. Shadows are an elevation scale (`xs`, `sheet`, `page`, `float`, `hover`). The folded corner and folder tabs were removed.
- **Shell.** One header for every width, with a tools mega menu on desktop and a full menu on smaller screens. It replaces the sidebar, icon rail and tab bar. A full footer carries product, project and legal links.
- **Product pages.** A home page with real screenshots and an architecture diagram, About, Sponsor and Changelog pages, and Markdown legal pages that share `Legal.astro`.
