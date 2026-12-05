# Changelog

All notable changes to PaperLab are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/). PaperLab is a website, so a version
names a state of the live site rather than a package you install.

## [Unreleased]

### Changed

- A floating, rounded header. The Tools menu opens on hover (or click, or
  the keyboard) and shows tools by category with a short description of
  each, plus quick links to the Studio, Ask a PDF and popular tools.
- On phones and tablets, the menu is a floating panel with collapsible
  tool categories.
- Search opens as a panel over the header, like the Tools menu: filter by
  category, results grouped by category with matches highlighted, and a
  preview of the selected tool showing what it takes and what it gives.
  Matching is smarter and forgives missing letters.
- Smoother interactions throughout: buttons, cards, switches, menus,
  dialogs, toasts, the file list and the Studio toolbar all respond with
  short animations, and pages cross-fade as you move between them. All of
  it turns off if your system asks for reduced motion.
- Pages are about 19 KB lighter: the search list now loads on first use.

### Fixed

- The phone and tablet menu collapsed to a thin strip and showed the page
  behind it.
- The desktop Tools menu left large empty gaps and ran off shorter screens.
- Opening search with the keyboard now closes an open Tools menu.

## [2.2.0] - 2026-12-05

### Added

- A product website: a new home page with screenshots, an architecture diagram
  and an FAQ, plus About, Sponsor and Changelog pages.
- Legal and policy pages: Privacy policy, Terms of use, Cookies and storage,
  Acceptable use, Copyright and takedown, Security, Accessibility and
  Open-source licences.
- GitHub Sponsors support, a sponsor button in the header, and a
  `FUNDING.yml` file.
- Community files: contributing guide, code of conduct, security policy,
  issue and pull request templates, Dependabot configuration and a
  `security.txt` file.
- Interface tests that check every control can be clicked, on phone, tablet
  and desktop screen sizes, and that touch scrolling works over documents.

### Changed

- A new, quieter visual design ("Ledger"): Inter for all text, a neutral grey
  palette with one green brand colour, and a blue focus ring.
- One header for every screen size, with a tools menu, search, a link to the
  source code and a mobile menu. It replaces the sidebar and bottom tab bar.
- A full site footer with product, project and legal links.

### Fixed

- Swiping over a document in the Studio on a phone or tablet now scrolls the
  page instead of getting stuck.
- Toasts no longer block clicks on the controls underneath them.
- The Studio options panel on tablets now opens on screen, and it closes after
  you pick a tool so the document stays usable.
- Page thumbnails and previews load as you scroll inside the Studio on phones.
- The page organiser fills the available width instead of collapsing.
- Dialogs have unique labels, so screen readers announce the right title.

## [2.1.0] - 2026-12-05

### Changed

- An app-style redesign ("Blotter") for phone, tablet and desktop, with a
  sidebar on large screens and a bottom tab bar on phones.
- The Studio became a single workspace for editing, signing, annotating and
  organising pages.

### Added

- Cloudflare Workers Previews for every branch.

## [2.0.0] - 2026-12-04

### Changed

- A complete rewrite. All 41 tools now run in the browser using PDF.js,
  pdf-lib, qpdf (WebAssembly) and Tesseract. Files are no longer uploaded to
  a server.
- The site is built with Astro and Svelte and served by Cloudflare. A small
  Cloudflare Worker handles AI features and web page capture only.

### Removed

- The Go server, Docker images and server-side processing from version 1.

## [1.x] - 2026-10-26 to 2026-11-05

The first version: a Go server that processed PDFs on the server, with
optional Google Drive import and export, and Docker deployment. It is
preserved in the repository history before commit `9e2141a`.

[2.2.0]: https://github.com/c0d3h01/PapperLab/compare/b25db07...HEAD
[2.1.0]: https://github.com/c0d3h01/PapperLab/compare/47de4f7...b25db07
[2.0.0]: https://github.com/c0d3h01/PapperLab/compare/4990510...47de4f7
