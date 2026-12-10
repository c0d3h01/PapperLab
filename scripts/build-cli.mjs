// Bundles the npm package (packages/cli) from the shared engine. pdf.js and
// qpdf stay external: they ship their own workers and WebAssembly files and
// are installed as the package's dependencies.
import { chmod, mkdir } from "node:fs/promises";
import { build } from "esbuild";

const out = new URL("../packages/cli/dist/tools.mjs", import.meta.url).pathname;
await mkdir(new URL("../packages/cli/dist/", import.meta.url), { recursive: true });
await build({
  entryPoints: [new URL("../packages/cli/src/main.ts", import.meta.url).pathname],
  outfile: out,
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  minify: true,
  legalComments: "linked",
  banner: { js: "#!/usr/bin/env node" },
  // Browser-only engine paths (OCR, rendering) are never reached from the CLI.
  external: ["pdfjs-dist", "pdfjs-dist/*", "@neslinesli93/qpdf-wasm", "tesseract.js", "@tesseract.js-data/*"],
  logLevel: "warning",
});
await chmod(out, 0o755);
console.log(`built ${out}`);
