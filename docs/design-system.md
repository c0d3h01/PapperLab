# Tools design system

## Context and goals

Tools is quiet and monochrome. It reads like a well-kept text document: one column, black on white (or light grey on near-black), the system's own font, and a list of tools you can move through with the keyboard. Nothing on the page is decoration; the tools are the content.

The system has three goals:

- The page loads with no web fonts, no images and no layout shift.
- Every colour pair passes WCAG 2.2 AA in both themes.
- Interaction states are explicit and work with the keyboard first.

All values live in `src/styles/tokens.css`. `tests/unit/tokens.test.ts` checks the contrast of every text, control and fill pair. `scripts/lint-tokens.mjs` rejects raw colours and font sizes outside the token file.

## Design tokens and foundations

### Colour

| Role | Token | Light | Dark | Use |
| --- | --- | --- | --- | --- |
| Page and surface | `--color-page`, `--color-surface` | `#FFFFFF` | `#0A0A0A` / `#111111` | Canvas, fields, panels |
| Sunken | `--color-surface-sunken` | `#FAFAFA` | one step lighter than the page | Hover highlight, icon tiles, the drop area while dragging |
| Text | `--color-text` | `#111111` | `#EDEDED` | Body and headings |
| Muted text | `--color-text-muted` | `#5E5E5E` | | Taglines, meta, footer |
| Primary | `--color-accent` | `#111111` | `#EDEDED` | Primary buttons, selection, the Studio's active tool |
| Text on primary | `--color-on-accent` | `#FFFFFF` | `#0A0A0A` | Labels on the primary fill |
| Focus | `--color-focus` | `#111111` | `#EDEDED` | 2px outline, 2px offset |
| Lines | `--color-border-subtle`, `--color-border` | hairline / 3:1 | | Dividers and field edges |
| Success, warning, danger | `--color-success`, `--color-warning`, `--color-danger` | green, amber, red text shades | lighter shades | Status only. They are the only colour in the interface |

Group colours (`--tab-*`, `--group-*`) are neutral greys. Groups are told apart by their heading and position, not by hue.

### Typography

One family: the platform's system font (`system-ui`, San Francisco, Segoe UI, Roboto). `--font-mono` is the system monospace and is used for keyboard hints, code and short technical labels only.

| Style | Token | Size | Weight | Notes |
| --- | --- | --- | --- | --- |
| Page title | `--text-4xl` / `--text-3xl` | 32–48px fluid | 600 | Tracking about -0.02em, line height 1.1 |
| Section title | `--text-sm` | 14px | 600 | Plain text, sentence case, sits above a hairline |
| Lead | `--text-lg` | 20px | 400 | Muted colour |
| Body | `--text-md` | 16px / 1.55 | 400 | |
| Dense UI, taglines | `--text-sm` | 14px | 400–500 | |
| Meta | `--text-xs` | 12px | 400–500 | Nothing renders smaller |
| Label caps | `--label-caps` | 12px | 500 | Monospace; keyboard hints and tags only |

### Layout, spacing, radius and elevation

- **Column:** content pages use `.page--column` (`--shell-narrow`, 42rem). The header and footer narrow to the same width on those pages, so the whole page is one column. Tool pages and the Studio keep the wider `--shell` (68rem).
- **Spacing:** use the 4/8/12/16/24/32 tokens (`--space-1` … `--space-8`). Section rhythm uses `--space-section`.
- **Radius:** `--radius-sm` 6px for rows, tags and the highlight; `--radius-md` 8px for buttons and fields; `--radius-lg` 12px for the drop area and panels.
- **Elevation:** there is none on the page itself. Hairlines separate things. `--shadow-float` is for floating chrome only (the search palette, menus, toasts).

## The mark

The mark is the "T-square": the letter T drawn as the drafting tool, a head bar across the top and a ruled blade down the middle with alternating long and short ticks, on a rounded ink tile. It sits on a 64-unit grid: the tile has a 15-unit radius, the head is 40 by 11 units at y 13, and the blade is 11 units wide from y 26 to 51, with ticks cut from its right edge.

- **Sources:** `public/favicon.svg` (it switches to the light tile in a dark system theme) and `src/components/Logo.astro` (the same shapes, coloured with theme tokens). `npm run assets` renders the PNG icons and the share image from the favicon, so change the shapes there and keep the `head` and `blade` classes.
- **Colours:** ink tile and paper T in light; `#EDEDED` tile and `#0A0A0A` T in dark. Never a brand colour.
- **Lockup:** the mark, a gap of a quarter of its width, then "tools" in lower case, system font, semibold, -0.025em tracking. Keep half the head's height of clear space around it.
- **Motion:** on hover (fine pointers only) the blade slides down 4 units over `--duration-base`, like a ruler being drawn; on press the mark scales to 0.94.
- **Don't:** recolour, rotate, outline or stretch it, or add more ticks.

## Motion

Motion answers a person's action. Nothing moves on its own except progress and one load reveal.

| Moment | Motion | Timing |
| --- | --- | --- |
| Press on any button, row or link-button | `scale(0.97)`–`scale(0.99)` | `--duration-instant`, `--ease-out` |
| Pointer moves over the tool list | One highlight slides to the hovered row | `--duration-base` (220ms), `--ease-out`; fine pointers only |
| Arrow keys in the tool list | The highlight jumps, without animation | none |
| First load of the home and tools pages | Intro, drop area and list rise 6px and fade in, 60ms apart | `--duration-slow`; once |
| FAQ opens | Height animates with `interpolate-size` and the "+" turns 45° | `--duration-base` |
| Page scrolls | The header's bottom hairline fades in (scroll-driven) | tied to scroll |
| A file is dragged over the drop area | Border turns solid, background sinks, `scale(1.01)` | `--duration-fast` |
| The tools sheet is dragged on a phone | Follows the finger 1:1 after 10px; resists past open; on release, closes if the projected resting point is past halfway | Finishes at the finger's speed on `--ease-drawer`, 120–400ms |
| A toast arrives and leaves | Rises into the corner on wide screens, drops in under the top bar on phones; leaves the way it came | `--duration-slow` in, 160ms out |

Under `prefers-reduced-motion: reduce` every duration token becomes 0ms and the load reveal is a fade only.

## Component-level rules

### Tool list (`ToolIndex.astro`)

- **Anatomy:** a filter field, then one section per group (title and count), then rows. A row is an icon, the tool name, a one-line tagline and an optional `AI` or `Web` tag.
- **Keyboard:** `/` focuses search; in the filter, ↑ and ↓ move the active row, Enter opens it, Esc clears the filter.
- **Rule:** rows have no box, border or shadow. The sliding highlight is the only hover state.

### Tools drawer (`ToolsDrawer.astro`)

- **Anatomy:** opened from "Tools" in the header. On wide screens a panel under the header: groups with their count on the left, the chosen group's blurb and tools in two columns on the right, links to the full list and the Studio at the foot. On phones and tablets a sheet from the right with every group stacked.
- **Behaviour:** it opens on the group of the tool you are on. Hovering a group (fine pointers) or pressing ↑ ↓ Home End switches it. Esc, the scrim, a click outside or opening search closes it and returns focus to the trigger.
- **Motion:** the panel fades in and settles 6px down with `--ease-out`; the sheet slides in with `--ease-drawer`. Switching groups does not animate: it is used many times in a row.
- **Gesture:** on phones and tablets the sheet can be dragged back off to the right, and caught and pulled back while it is still closing. Vertical drags scroll the list; a drag that ends over a link does not open it.

### Button

- **Variants:** Primary (ink fill), Default (surface with a hairline), Ghost, Quiet and Danger.
- **States:** hover one step darker on fine pointers only; 2px focus outline; `scale(0.97)` when pressed; disabled uses sunken fill and muted text; loading sets `aria-busy` and keeps the label.
- **Rule:** labels never wrap. Below 640px, primary actions stretch to the full width.

### Drop area

- A dashed hairline box with a small icon tile and the line "Nothing is uploaded" close to it. Dragging a file over it makes the border solid.

### Fields

- 44px tall, 8px radius, `--color-border` edge. Focus shows the outline; an error shows a danger border and the message below, linked with `aria-describedby`.

## Accessibility requirements

- Every text token reaches 4.5:1, and every border and focus token 3:1, on page, surface and sunken, in both themes. `npm test` checks this.
- Every interactive element shows a visible 2px focus outline when reached by keyboard.
- Touch targets are at least 44 × 44px.
- Translucent chrome (the header, the sticky bars on phones, dialog backdrops) uses the `--material-*` and `--scrim-blur` tokens. They turn solid under `prefers-reduced-transparency: reduce`, and also gain a strong edge under `prefers-contrast: more`.
- Colour is never the only signal: status text always says what happened.

## Content and tone

- Sentence case everywhere.
- Buttons say what happens ("Compress PDF"), and results echo it ("Compressed").
- Errors say what failed and how to fix it, without apology.

## Anti-patterns

- Adding a brand colour, gradient, glow or illustration. The interface is monochrome; colour means status.
- Adding a web font. The system font is the design.
- Putting tools in cards with borders and shadows. Use rows.
- Animating keyboard actions, the search palette, or anything that happens many times a minute.
- Eyebrow labels above headings, numbered markers on things that are not steps, arrows on every link.

## QA checklist

- [ ] `npm run check` is clean, which includes the token lint.
- [ ] `npm test` passes, which includes the contrast checks for both themes.
- [ ] `npm run test:e2e` passes, covering every tool and the UI checks.
- [ ] No horizontal scroll at 390px wide.
- [ ] Tabbing through the page shows a focus outline on every stop.
- [ ] Screenshots at 1440px and 390px, light and dark.
