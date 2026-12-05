# PaperLab

Open-source PDF tools that run in your browser. Merge, split, compress, convert, edit, sign, redact, OCR and question documents. Files never leave your device.

Live at **https://pappers.harshalsawant.com**. Independent, and not affiliated with any other PDF product.

## What runs where

| Runtime | Tools | What leaves the device |
| --- | --- | --- |
| Browser | 37 of 41 tools | Nothing |
| Workers AI | summarise, translate, ask a PDF | Extracted text only (for chat, just the passages that match the question). Summarise and chat fall back to on-device methods. |
| Browser Run | HTML to PDF from a URL, or in high-fidelity mode | The URL or the HTML |

OCR fetches Tesseract language data from jsDelivr the first time a language is used. Optional Google Drive import and save talk to Google directly from the browser.

## Stack

- **Astro 7** static site. Each tool has a prerendered page at `/tools/<id>/`.
- **Svelte 5** islands for the tool runner, Studio, chat, search and Drive.
- **Engine** in `src/engine/`, all TypeScript:
  - pdf-lib (Cantoo fork) writes PDFs and handles encryption and PDF/A.
  - pdf.js renders pages.
  - qpdf compiled to WebAssembly repairs files.
  - Tesseract.js runs OCR.
  - fflate and native OOXML readers and writers handle Office files.
- **Worker** in `worker/`: Hono on Cloudflare Workers, serving `/api/*` only. It checks origins, limits body sizes and is rate limited. Static assets never invoke it.

## Layout

| Path | What it holds |
| --- | --- |
| `src/engine/` | The PDF engine. Every tool runs here, in the browser or in Node for tests. |
| `src/catalog/` | The tool list, options and copy. |
| `src/components/` | Svelte and Astro components. `studio/` is the visual editor. |
| `src/pages/` | Routes. Legal pages are Markdown using `src/layouts/Legal.astro`. |
| `src/styles/` | `tokens.css` (every colour, size and duration), then components, site and motion layers. |
| `src/lib/site.ts` | Links and the legal "last updated" date. |
| `worker/` | The `/api` Worker. |
| `tests/unit/` | Vitest, including every engine tool against real PDFs in `testdata/`. |
| `tests/e2e/` | Playwright: every tool (`run.mjs`) and interface checks on phone, tablet and desktop (`ui.mjs`). |
| `scripts/` | `vendor.mjs` copies engine assets to `public/vendor/`; `lint-tokens.mjs` enforces design tokens. |

## Develop

Requires the Node version in `.node-version` (22).

```sh
npm install
npm run dev          # vendor engine assets, start Astro on :4321
npm run preview      # build and serve with wrangler dev, including /api
```

```sh
npm run check        # Astro, Svelte and Worker types, plus token lint
npm test             # unit tests
npm run build        # static site in dist/
npm run test:e2e     # Playwright; set BASE_URL to test a deployment
```

`public/vendor/` is generated and not committed.

## Deploy

Cloudflare Workers Builds deploys automatically:

| Branch | Command | Result |
| --- | --- | --- |
| `main` | `npx wrangler deploy` | Production |
| any other | `npx wrangler preview` | A public Preview URL for that branch |

`wrangler.jsonc` declares the custom domain, static assets, the `AI` and `BROWSER` bindings, two rate limiters and observability. The `previews` block repeats the bindings with separate rate-limit namespaces.

| Setting | Where | Purpose |
| --- | --- | --- |
| `AI_MODEL` | `wrangler.jsonc` vars | Workers AI model |
| `ALLOWED_ORIGINS` | `wrangler.jsonc` vars | Extra origins allowed to call `/api/*` (default: same origin only) |
| `PUBLIC_SITE_URL` | build env | Canonical origin |
| `PUBLIC_GOOGLE_CLIENT_ID`, `PUBLIC_GOOGLE_API_KEY`, `PUBLIC_GOOGLE_APP_ID` | build env | Optional Google Drive; leave empty to hide it |

Security headers: Astro emits a hash-based CSP on every page, and `public/_headers` adds HSTS, `frame-ancestors`, `nosniff` and a permissions policy.

## Contributing

Bug reports, tests and focused pull requests are welcome. For new tools or large changes, open an issue first. Report security problems privately, as described in [SECURITY.md](SECURITY.md).

House rules:

- **Files stay on the device.** A change must not upload a user's file.
- **Use the tokens.** `npm run check:tokens` rejects raw colours, font sizes, `z-index` and `!important` outside `tokens.css`.
- **Accessible by default.** Keyboard access, accessible names, and WCAG 2.2 AA contrast in both themes. `tests/unit/tokens.test.ts` checks the contrast.
- **Plain copy.** Sentence case, and buttons that say what they do.
- **Few dependencies.** A new runtime dependency needs a reason, an Apache-2.0-compatible licence and an entry in `THIRD_PARTY_NOTICES.md`.

## Versioning and releases

There is no changelog file; history lives in git.

- Branch from `main` and open a pull request. `main` is always deployable.
- Pull request titles follow [Conventional Commits](https://www.conventionalcommits.org/): `feat:`, `fix:`, `perf:`, `refactor:`, `docs:`, `test:`, `build:`, `ci:` or `chore:`. Pull requests are squash-merged, so the title becomes the commit on `main`.
- Versions follow [SemVer](https://semver.org/). To release, bump `version` in `package.json` on `main`, then push a matching tag:

  ```sh
  git tag -a v2.3.0 -m "v2.3.0" && git push origin v2.3.0
  ```

  `.github/workflows/release.yml` creates the GitHub Release with notes generated from the merged pull requests, grouped by label (`.github/release.yml`).

## License

Copyright 2026 Harshal Sawant. Licensed under the [Apache License 2.0](LICENSE). Third-party components are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and on `/licenses/`.
