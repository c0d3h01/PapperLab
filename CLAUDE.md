@AGENTS.md

## Notes for Claude Code

- Read `docs/architecture.md` before changing the engine and `docs/adding-a-tool.md` before adding a tool.
- Read `docs/design-principles.md` and `docs/design-system.md` before any visual change, and take a screenshot of the result at desktop and phone widths before calling it done.
- Unit tests need `npm run vendor` first, or font-dependent tests fail.
- OCR e2e downloads nothing at run time: language data is vendored from `@tesseract.js-data/*`.
- After a failing test run, re-run only the failing files while fixing.
