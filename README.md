# PaperLab

Free, open-source PDF and image tools that run in your browser. Merge, split, compress, convert, edit, sign, redact, OCR and ask questions of your documents, and shrink, resize, crop or clean your photos, without uploading anything.

**Use it at https://pappers.harshalsawant.com.** No account, no ads, no tracking.

## Your files stay on your device

52 of the 56 tools run entirely in your browser tab. The file is read into the tab's memory, processed there and handed back as a download. Nothing is sent anywhere.

Four tools need a service, and only send what they must:

| Tool | What is sent | Where |
| --- | --- | --- |
| Summarise, Translate, Ask a PDF | Extracted text only, never the file. Ask a PDF sends just the passages that match your question. | Cloudflare Workers AI |
| HTML to PDF from a web address, or in high-fidelity mode | The address or the HTML | Cloudflare Browser Run |

OCR language data is served from this site, so OCR also stays on the device.

The full details are in the [privacy policy](https://pappers.harshalsawant.com/privacy/).

## What you can do

| Group | Tools |
| --- | --- |
| Organise | Merge, split, remove or extract pages, reorder, rotate, crop, N-up, booklet |
| Edit & sign | Edit text and shapes, sign, watermark, page numbers, metadata, fill a form, export form data |
| Convert | Word, PowerPoint, Excel, CSV, images and HTML to PDF; PDF to Word, PowerPoint, Excel, images, text and Markdown; extract images |
| Images | Compress (with a target file size), resize, convert between JPG, PNG and WebP, crop or trim, rotate, remove location and camera data, make a favicon set |
| Optimise | Compress, repair, OCR, PDF/A, flatten |
| Security | Protect with AES-256, unlock, redact, compare |
| Files & data | Checksums (SHA-256, SHA-1, SHA-512, MD5, CRC32) with verify and compare, make or open a ZIP, Base64 encode and decode, format and validate JSON, CSV to JSON, JSON to CSV, QR codes |
| AI | Summarise, translate, ask a PDF |

The [Studio](https://pappers.harshalsawant.com/studio/) is a visual editor for editing, signing, organising, redacting and cropping, with undo and a signature pad.

## Contributing

Start with [CONTRIBUTING.md](CONTRIBUTING.md). How the code fits together is in [docs/architecture.md](docs/architecture.md), how to add a tool in [docs/adding-a-tool.md](docs/adding-a-tool.md), and the visual rules in [docs/design-system.md](docs/design-system.md).

## Problems and requests

- **Something broken or missing?** [Open an issue](https://github.com/c0d3h01/PapperLab/issues/new/choose). Please don't attach documents with personal information.
- **Security problem?** Report it privately, as described in [SECURITY.md](SECURITY.md).
- **Releases** and what changed in each are on the [releases page](https://github.com/c0d3h01/PapperLab/releases). The version you're using is shown at the bottom of every page.

## Run your own copy

PaperLab is a static Astro site with a small Cloudflare Worker for the AI and web-capture tools. You need Node 22.

```sh
npm install
npm run dev        # http://localhost:4321
npm run preview    # build and serve with the Worker, including /api
```

`npm run deploy` builds and deploys to your own Cloudflare account with Wrangler. `wrangler.jsonc` lists the bindings it needs.

## License

Copyright 2026 Harshal Sawant. Licensed under the [Apache License 2.0](LICENSE). Third-party components are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
