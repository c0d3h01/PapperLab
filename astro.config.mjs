import svelte from "@astrojs/svelte";
import { defineConfig } from "astro/config";

// PaperLab is a fully static site. Every page is prerendered and served as a
// Cloudflare Workers static asset; the only server code is worker/index.ts,
// which handles /api/* (see wrangler.jsonc).
export default defineConfig({
  site: process.env.PUBLIC_SITE_URL || "https://paperlab.dev",
  output: "static",
  trailingSlash: "ignore",
  build: {
    format: "directory",
    assets: "_assets",
  },
  integrations: [svelte()],
  vite: {
    worker: {
      format: "es",
    },
    optimizeDeps: {
      exclude: ["@neslinesli93/qpdf-wasm"],
    },
    build: {
      target: "es2022",
      chunkSizeWarningLimit: 1500,
    },
  },
});
