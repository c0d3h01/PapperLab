# Contributing to PaperLab

Thanks for helping. Bug reports, accessibility reports, tests, docs and
focused pull requests are all welcome. By taking part you agree to follow our
[code of conduct](CODE_OF_CONDUCT.md).

## Before you start

- **Bugs.** Search [existing issues](https://github.com/c0d3h01/PapperLab/issues)
  first, then [open a new one](https://github.com/c0d3h01/PapperLab/issues/new/choose).
  Don't attach a PDF that contains personal or confidential information. Make
  a test file that shows the problem instead.
- **Security problems.** Don't open an issue. Follow [SECURITY.md](SECURITY.md).
- **New tools or large changes.** Open an issue or a
  [discussion](https://github.com/c0d3h01/PapperLab/discussions) before writing
  code, so we can agree on the approach.

## Set up

You need Node.js 22 or later.

```bash
npm install
npm run dev
```

`npm run dev` copies the PDF engine's assets into `public/vendor/` and starts
Astro at http://localhost:4321. The `/api` routes (AI and web capture) need
the Worker: run `npm run preview` to build the site and serve it with
`wrangler dev`.

## Project layout

| Path | What it holds |
| --- | --- |
| `src/engine/` | The PDF engine. Every tool runs here, in the browser or in Node for tests. |
| `src/catalog/tools.ts` | The list of tools, their options and their copy. |
| `src/components/` | Svelte and Astro components. `studio/` is the document editor. |
| `src/pages/` | Routes. Legal pages are Markdown files using `src/layouts/Legal.astro`. |
| `src/styles/tokens.css` | Design tokens. Every colour, size, radius and shadow lives here. |
| `worker/` | The Cloudflare Worker for `/api/*`. |
| `tests/unit/` | Vitest tests, including the engine run against real PDFs. |
| `tests/e2e/` | Playwright: every tool in Chromium (`run.mjs`) and interface checks (`ui.mjs`). |

## Making a change

1. Fork the repository and create a branch from `main`.
2. Keep the change focused. One fix or feature per pull request is easiest to
   review.
3. Add or update tests. Engine changes need a unit test. Interface changes
   should pass `tests/e2e/ui.mjs` on all three device sizes.
4. Run the checks:

   ```bash
   npm run check
   npm test
   npm run build
   npm run test:e2e
   ```

5. Open a pull request and fill in the template. Explain what changed and why,
   and add screenshots for visible changes in light and dark themes.

## House rules

- **Files stay on the device.** A change must not upload a user's file
  anywhere. Features that need a server send the least data possible and say
  so in the interface and in the privacy policy.
- **Use the design tokens.** `npm run check:tokens` rejects raw colours,
  literal font sizes, raw `z-index` values and `!important` outside
  `tokens.css`.
- **Accessibility is part of done.** Controls need accessible names, work
  with a keyboard, and meet WCAG 2.2 AA contrast in both themes.
- **Plain language.** Interface copy uses sentence case and plain verbs, and
  says what a button does ("Merge PDFs", not "Submit").
- **Dependencies.** Prefer the platform and existing libraries. A new runtime
  dependency needs a reason, a licence that is compatible with Apache-2.0, and
  an entry in `THIRD_PARTY_NOTICES.md`.

## Licence

PaperLab is licensed under the [Apache License 2.0](LICENSE). By submitting a
contribution, you agree that it is licensed under the same terms, as described
in section 5 of the licence.
