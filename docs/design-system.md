# PaperLab design system: Impeccable

## Context and goals

PaperLab uses a graphic, editorial-poster look: warm and confident, with cream sheets, ink text, an amber brand colour and burnt-orange bands that set the rhythm of a page.

The system has three goals:

- One typeface family carries the whole product, so every page reads as the same voice.
- Every colour pair passes WCAG 2.2 AA in both themes.
- Interaction states are explicit and work with the keyboard first.

All values live in `src/styles/tokens.css`. `tests/unit/tokens.test.ts` checks the contrast of every text, control and fill pair. `scripts/lint-tokens.mjs` rejects raw colours and font sizes outside the token and font files.

## Design tokens and foundations

### Colour

| Role | Token | Light | Dark | Use |
| --- | --- | --- | --- | --- |
| Primary | `--color-accent` | `#CC8800` amber | `#F0A92B` | Primary buttons, selection, the Studio's active tool, the chat's own messages |
| Text on primary | `--color-on-accent` | `#111827` | `#111827` | Labels on amber (6.0:1) |
| Secondary | `--color-band` | `#C55221` burnt orange | `#C55221` | Full-bleed bands, folded corner of the mark |
| Text on secondary | `--color-on-band` | `#FFFFFF` | `#FFFFFF` | Solid white only (4.56:1) |
| Annotation | `--color-pen` | `#A84418` | `#F59E6B` | Eyebrows, callout balloons, dimension lines |
| Focus | `--color-focus` | `#C55221` | `#F59E6B` | 2px focus outline, 2px offset |
| Page | `--color-page` | `#FAF5EB` cream | `#0B0E14` | Canvas |
| Surface | `--color-surface` | `#FFFFFF` | `#111827` | Cards, sheets, fields |
| Text | `--color-text` | `#111827` | `#F3F4F6` | Body and headings |
| Success | `--color-success` | `#15803D` | `#4ADE80` | Text; `#16A34A` is for fills only |
| Warning | `--color-warning` | `#B45309` | `#FBBF24` | Text; `#D97706` is for fills only |
| Danger | `--color-danger` | `#B91C1C` | `#F87171` | Text and destructive buttons; `#DC2626` is for fills only |

**Accessibility trade-offs.** The brand's own success, warning and danger values (`#16A34A`, `#D97706` and `#DC2626`) miss 4.5:1 on cream. Their text tokens therefore use one shade darker, and the brand values are kept for fills and dots. For the same reason, amber never carries text on a light surface (2.96:1).

### Typography

| Style | Font | Size / line height | Weight | Notes |
| --- | --- | --- | --- | --- |
| Display (`--text-4xl`…`--text-6xl`) | Chakra Petch | 32–92px, fluid / 0.94–1.02 | 700 | Tracking -0.02em to -0.03em; posters and page titles only |
| h1, page head (`--text-3xl`) | Chakra Petch | 32px / 1.25 | 700 | |
| Section and panel titles (`--text-2xl`, `--text-xl`) | Chakra Petch | 24 / 20px | 600–700 | |
| Lead (`--text-lg`) | Chakra Petch | 20px / 1.65 | 400 | |
| Body (`--text-md`) | Chakra Petch | 16px / 1.55 | 400 | |
| Dense UI (`--text-sm`) | Chakra Petch | 14px | 400–600 | |
| Meta (`--text-xs`, `--text-2xs`) | Chakra Petch | 12px | 500 | Nothing renders smaller |
| Label caps (`--label-caps`) | JetBrains Mono | 12px / 1.2 | 600 | Uppercase, tracking 0.08em |
| Code, kbd | JetBrains Mono | 0.92em | 400 | |

Chakra Petch ships weights 400 to 700 here, plus a regular italic. Requests for heavier weights resolve to 700.

### Spacing, radius and elevation

- **Spacing:** the 4/8/12/16/24/32 tokens are `--space-1`, `--space-2`, `--space-3`, `--space-4`, `--space-6` and `--space-8`. Section rhythm uses `--space-section`.
- **Radius:**
  - `--radius-sm` 4px: chips and tags.
  - `--radius-md` 8px: buttons and fields.
  - `--radius-lg` 12px: cards.
  - `--radius-xl` 16px: panels and bands' inner sheets.
  - Pills are for badges only.
- **Elevation:** edges are translucent shadow rings (`--shadow-ring`, `--shadow-sheet`), never solid borders. Floating chrome uses `--shadow-float`.

## Component-level rules

### Button

- **Anatomy:** an optional 20px icon, a label and an optional trailing icon. The height is `--size-control-md` (44px); `--size-control-lg` (52px) is reserved for heroes.
- **Variants:**
  - Primary: amber, with ink text.
  - Default: white, with a ring.
  - Ink: ink fill, used on bands and on burnt orange.
  - Ghost: transparent, with a ring.
  - Quiet: no fill.
  - Danger: red, with white text.
- **States:**
  - Hover: one step darker. Only applies to fine pointers.
  - Focus-visible: a 2px burnt-orange outline.
  - Active: `scale(0.97)`.
  - Disabled: sunken fill and subtle text, with no hover.
  - Loading: `aria-busy` and a spinner. The label stays.
- **Rule:** a primary button must not sit on a burnt-orange band. Use Ink there instead, because amber on burnt orange has no edge.
- **Edge cases:** labels never wrap. Below 640px, hero actions stretch to full width.

### Bands

- **Anatomy:** a full-bleed `section.band` with a `.page` inside it.
- **Rules:**
  - Text on a band must be solid `--color-on-band`. Muted or translucent text is not allowed, because the contrast budget is used up.
  - Anything quieter, such as captions or tool chips, sits on a white card inside the band.
- **Rhythm:** cream and burnt orange alternate. Two bands must not touch.

### Cards (tool cards, drawers, steps)

- **Anatomy:** a white surface with a 12px radius and `--shadow-sheet`. A 4px tab in the group colour sits on the top edge.
- **States:**
  - Hover: `--shadow-hover` and a 1px lift, only on fine pointers.
  - Active: `scale(0.985)`.
  - Focus-visible: an outline.

### Labels (eyebrows, dimension notes, sticky notes)

- **Style:** label caps, uppercase JetBrains Mono at 12px.
- **Rule:** label text must be short (at most 5 words) and must never be the only place a fact appears.

### Fields

- **Anatomy:** a 44px height, an 8px radius, and a border in `--color-border` (3:1).
- **States:**
  - Focus: a burnt-orange outline.
  - Error: a danger border, plus the message below the field, linked with `aria-describedby`.

## Accessibility requirements and acceptance criteria

- Every text token must reach 4.5:1, and every border and focus token 3:1, on page, surface and sunken, in both themes. `npm test` checks this.
- Every interactive element must show a visible 2px focus outline when reached by keyboard. Check this by tabbing through each page; no element may be skipped or hidden.
- Touch targets must be at least 44 × 44px.
- `prefers-reduced-motion: reduce` must stop the format strip and remove movement. Colour and opacity changes may stay.
- Decorative props (stamp, tape, notes, dimension lines) must carry `aria-hidden="true"`, and the facts they show must also appear in text.

## Content and tone

Copy is concise, confident and helpful:

- Use sentence case, apart from label caps.
- Buttons say what happens. "Compress PDF" is right; "Submit" is wrong.
- Errors say what failed and how to fix it. "This file is password-protected. Enter the password to open it." is right; "Something went wrong." is wrong.
- An action keeps its name through the whole flow. A "Compress PDF" button leads to a "Compressed" result.

## Anti-patterns

- Do not put amber text on cream or white. Use `--color-accent-text` (`#8A5C00`) instead.
- Do not use cream or translucent white text on a band. Use solid white.
- Do not set a font size outside the scale, for example `font-size: 15px`. Use a token.
- Do not use a third typeface for decoration. Chakra Petch and JetBrains Mono cover every role.
- Do not animate keyboard-driven or high-frequency surfaces, such as the search palette and list navigation.

## Migration notes

- The 2, 6, 10 and 20px spacing steps (`--space-0-5`, `--space-1-5`, `--space-2-5` and `--space-5`) predate this system. New work must use the 4/8/12/16/24/32 steps. Old uses move over as their components are touched.
- Inter, Archivo and Caveat are removed. Former handwritten notes are now label caps.

## QA checklist

- [ ] `npm run check` is clean, which includes the token lint.
- [ ] `npm test` passes, which includes the contrast checks for both themes.
- [ ] `npm run test:e2e` passes, covering every tool and the UI checks.
- [ ] No horizontal scroll at 390px wide.
- [ ] Tabbing through the page shows a focus outline on every stop.
- [ ] Bands alternate with cream and carry only solid white text.
- [ ] The new UI uses no raw hex values, and no fonts other than Chakra Petch and JetBrains Mono.
