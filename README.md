# PaperLab

PaperLab is an open-source PDF workshop with 41 tools that run **in your browser**. Merge, split, compress, convert, edit, sign, redact, OCR and question documents. The files never leave your device. The site is static and hosted on Cloudflare. A small Worker exists only for what a browser cannot do on its own: run a language model, and render a remote web page.

PaperLab is independent and not affiliated with any other PDF product.

## Tools

| Group | Tools |
| --- | --- |
| Organise | merge, split, remove pages, extract pages, organise (Studio), rotate, crop (Studio), N-up, booklet |
| Optimise | compress, repair, OCR, PDF/A, flatten |
| Convert | Word, PowerPoint, Excel/CSV, images, scans and HTML to PDF; PDF to Word, PowerPoint, Excel, JPG/PNG/WebP, text and Markdown; extract images |
| Edit | edit (Studio), sign (Studio), watermark, page numbers, metadata |
| Security | protect (AES-256), unlock, redact (Studio + search), compare |
| Forms | fill form, export form data |
| AI | summarise, translate, ask a PDF |

The **Studio** (`/studio/`) is a visual editor that has five modes: edit, sign, organise, redact and crop. It includes undo/redo, keyboard nudging and a signature pad (draw, type or upload).

## Where the work happens

| Runtime | Tools | What leaves the device |
| --- | --- | --- |
| Device | 37 tools | Nothing. |
| AI | summarise, translate, chat | Extracted text only, sent to Workers AI. For chat, only the passages that match the question. Summarise and chat fall back to on-device methods if the API is unavailable. |
| Cloud | HTML to PDF (URL or high-fidelity mode) | The URL or the HTML, sent to Cloudflare Browser Run. Uploaded HTML is typeset locally by default. |

OCR downloads Tesseract language data from jsDelivr the first time a language is used. Optional Google Drive import and save talk to Google directly from the browser.

## Stack

- **Astro 7** (static output). Every tool has its own prerendered page at `/tools/<id>/`, with its own title, description and JSON-LD.
- **Svelte 5** islands (runes) for the tool runner, Studio, chat and Drive.
- **Engine** (`src/engine/`), all TypeScript in the browser:
  - [pdf-lib (Cantoo fork)](https://github.com/cantoo-scribe/pdf-lib) for writing, encryption and PDF/A
  - [pdf.js](https://github.com/mozilla/pdf.js) for rendering and positioned text
  - [qpdf](https://github.com/qpdf/qpdf) compiled to WebAssembly for repair
  - [Tesseract.js](https://github.com/naptha/tesseract.js) for OCR
  - [fflate](https://github.com/101arrowz/fflate) for ZIP and OOXML
  - [UTIF](https://github.com/photopea/UTIF.js) for TIFF

  Office documents are read and written natively as OOXML, with no LibreOffice.
- **Threads.** Tools that need only pdf-lib, qpdf or OffscreenCanvas run in a dedicated Web Worker (`src/engine/worker.ts`). Tools that need pdf.js rendering or Tesseract run on the main thread, and those libraries use their own workers. Every tool can be cancelled and reports progress.
- **Worker API** (`worker/`, Hono on Cloudflare Workers). Its endpoints are `/api/health`, `/api/ai/summarize`, `/api/ai/chat` (streams SSE), `/api/ai/translate` and `/api/render/pdf`. It is protected by origin checks, body-size limits and Workers rate limiting. Static assets are matched first and never invoke the Worker.

## Interface

The interface is called **Ledger** internally. It's a quiet, product-style design: [Inter](https://github.com/rsms/inter) for all text (self-hosted, variable), neutral greys, one green brand colour (`#0b7a56`), and a blue focus ring that is never used for anything else. There is a light theme and a dark theme, and both meet WCAG 2.2 AA contrast.

One header serves every width:

| Width | Navigation | Studio panels |
| --- | --- | --- |
| Phone (under 40rem) | Logo, search, theme and a menu button that opens every tool group | The tool dock floats at the bottom; options slide up as a sheet |
| Tablet (40–64rem) | The same menu button | The dock is a left column; options slide in from the right |
| Desktop (64rem and up) | Tools mega menu, Studio, Ask a PDF, About, GitHub and Sponsor links | Options are a permanent column from 72rem |

Search opens from any page with `/`, `Ctrl+K` or `⌘K`, or from the search button. Every page ends with a full footer: product, tools by job, project and legal links.

### Product pages

| Page | Source |
| --- | --- |
| Home, with product screenshots, an architecture diagram and an FAQ | `src/pages/index.astro` |
| About, Sponsor, Changelog | `src/pages/about.astro`, `sponsor.astro`, `changelog.astro` (renders `CHANGELOG.md`) |
| Privacy, Terms, Cookies, Acceptable use, Copyright, Security, Accessibility | Markdown in `src/pages/*.md`, using `src/layouts/Legal.astro` |
| Open-source licences | `src/pages/licenses.astro` (renders `THIRD_PARTY_NOTICES.md`) |

Links and the legal "last updated" date live in `src/lib/site.ts`. The screenshots in `src/assets/screens/` are real captures of the app, served as responsive AVIF and WebP. The chat screenshot uses a stubbed AI reply, because the static preview has no Worker. `public/og.png` is the social sharing card.

The legal pages are a starting point written for this project. Have them reviewed by a lawyer before relying on them.

## Design system

Tokens are defined in three tiers in `src/styles/tokens.css`:

1. primitives (`--pl-*`)
2. semantic roles (`--color-*`, `--text-*`, `--space-*`), which the dark theme remaps. These include chrome (`--color-chrome*`) and brass (`--color-brass*`) roles for the app shell.
3. component tokens (`--button-*`, `--field-*`, `--sheet-*`)

Components live in `src/styles/components.css`, and the shell and page layouts in `src/styles/site.css`. Both use cascade layers and BEM-lite classes. The live style guide at `/design-system/` is rendered from the token file itself. The audit and the redesign notes are in [`docs/design-system/AUDIT.md`](docs/design-system/AUDIT.md).

Two checks enforce the system:

- `npm run check:tokens` rejects raw colours, literal font sizes, raw `z-index` and `!important` outside the token file.
- `tests/unit/tokens.test.ts` checks every text and control colour pair against WCAG 2.2 AA in both themes.

## Develop

Requires Node 22+.

```sh
npm install
npm run dev          # copies engine assets to public/vendor, starts Astro
```

```sh
npm run check        # astro sync, svelte-check, Worker types, token lint
npm test             # unit tests: engine tools run in Node against real PDFs
npm run build        # static site in dist/
npm run test:e2e     # every tool in Chromium, then interface checks on phone, tablet and desktop
```

`npm run vendor` copies the following from `node_modules` into `public/vendor/`, so the site serves them from its own origin:

- pdf.js worker, CMaps, standard fonts and wasm
- Tesseract worker and core
- qpdf.wasm
- the Noto fonts that tools embed into PDFs

`public/vendor/` is generated and not committed.

`npm run test:e2e` starts `astro preview`. That serves static files only, so there is no `/api`: summarise and chat run their on-device fallbacks, and translate is expected to report that the AI service is unavailable. Point the suite at a deployment with `BASE_URL=https://… npm run test:e2e`. Screenshots and a JSON report are written to `test-results/e2e/`.

## Deploy to Cloudflare

Production runs at **https://pappers.harshalsawant.com**, a custom domain on the `papperlab` Worker. Deploys are automatic through [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/):

| Trigger | Branches | Build command | Deploy command |
| --- | --- | --- | --- |
| Production | `main` | `npm run build` | `npx wrangler deploy` |
| Previews | every branch except `main` | `npm run build` | `npx wrangler preview` |

Merging a pull request into `main` deploys it. To deploy by hand instead:

```sh
npx wrangler login
npm run deploy       # build + wrangler deploy
```

`wrangler.jsonc` declares:

- the custom domain (`routes`), with `workers_dev` off and Preview URLs on
- the static assets from `dist/`, with `_headers` and `_redirects` in `public/`
- the Workers AI binding (`AI`)
- the Browser Run binding (`BROWSER`)
- two rate limiters
- observability (logs and traces)

| Setting | Where | Purpose |
| --- | --- | --- |
| `AI_MODEL` | `wrangler.jsonc` vars | Workers AI model for summaries, chat and translation. |
| `ALLOWED_ORIGINS` | `wrangler.jsonc` vars | Extra origins allowed to call `/api/*`. When empty, only same-origin requests are allowed. |
| `PUBLIC_SITE_URL` | build env | Canonical origin for links, Open Graph and the sitemap. |
| `PUBLIC_GOOGLE_CLIENT_ID`, `PUBLIC_GOOGLE_API_KEY`, `PUBLIC_GOOGLE_APP_ID` | build env | Optional Google Drive import and save. Leave them empty to hide the Drive buttons. |

`npm run preview` builds the site and runs it under `wrangler dev`, with the Worker included.

### Branch previews

Workers Builds deploys each pushed branch other than `main` as a [Worker Preview](https://developers.cloudflare.com/workers/previews/). The `previews` block in `wrangler.jsonc` repeats the bindings, because Previews do not inherit them. It gives the rate limiters their own namespaces, so Preview traffic does not use up the production limits. Workers AI and Browser Run are shared with production. Preview URLs are public unless you put Cloudflare Access in front of them.

To create a Preview by hand, run `npm run build && npx wrangler preview`. It is named after the current git branch.

### Security headers

`astro.config.mjs` enables Astro's CSP. Every page gets a `<meta>` policy that hashes each inline script and style. The policy allows:

- `'wasm-unsafe-eval'` for the WebAssembly engines
- jsDelivr for OCR language data
- Google's Drive and Picker origins

`public/_headers` adds the headers a meta tag cannot carry: `frame-ancestors`, HSTS, `X-Content-Type-Options` and a permissions policy.

### Google Drive (optional)

1. In Google Cloud, enable the Drive API and the Google Picker API.
2. Create a Web OAuth client with your site's origin, and request only the `drive.file` scope.
3. Restrict the API key to your origin and those two APIs.
4. Set the three `PUBLIC_GOOGLE_*` variables at build time.

Tokens use the Google Identity Services token model. They are kept in memory for the tab, and there is no client secret or server-side storage.

## Upgrading from 1.x

1.x was a Go server that shelled out to Ghostscript, Poppler, LibreOffice and Chromium, behind a vanilla-JS front end. 2.0 removes the server entirely. Old links still work:

- `/tool.html?tool=<id>` forwards to `/tools/<id>/`.
- `/tools.html`, `/studio.html`, `/chat.html` and `/privacy.html` redirect through `public/_redirects`.

## Contributing

Bug reports, tests and focused pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md). Report security problems privately, as described in [SECURITY.md](SECURITY.md). Notable changes are listed in [CHANGELOG.md](CHANGELOG.md).

## Sponsor

PaperLab has no ads, tracking or paid tier. If it's useful to you, please consider [sponsoring it on GitHub](https://github.com/sponsors/c0d3h01). Sponsorships pay for Workers AI, hosting and maintenance.

## License

Copyright 2026 Harshal Sawant. Licensed under the Apache License 2.0 (see `LICENSE`). Third-party components and fonts are listed in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
