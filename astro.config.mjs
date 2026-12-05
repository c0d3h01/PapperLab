import svelte from "@astrojs/svelte";
import { defineConfig } from "astro/config";

// PaperLab is a fully static site. Every page is prerendered and served as a
// Cloudflare Workers static asset; the only server code is worker/index.ts,
// which handles /api/* (see wrangler.jsonc).
export default defineConfig({
  site: process.env.PUBLIC_SITE_URL || "https://pappers.harshalsawant.com",
  output: "static",
  trailingSlash: "ignore",
  build: {
    format: "directory",
    assets: "_assets",
  },
  integrations: [svelte()],
  markdown: { syntaxHighlight: false },
  // Astro hashes every inline script and style it renders (island
  // bootstraps, the theme script) into a per-page CSP <meta>. Headers that a
  // meta tag cannot carry (frame-ancestors) live in public/_headers.
  security: {
    csp: {
      algorithm: "SHA-256",
      directives: [
        "default-src 'self'",
        "base-uri 'self'",
        "object-src 'none'",
        "form-action 'self'",
        "manifest-src 'self'",
        "font-src 'self' data:",
        "img-src 'self' data: blob: https://*.googleusercontent.com https://ssl.gstatic.com",
        // pdf.js, qpdf and Tesseract run in workers from this origin; Tesseract
        // language data comes from jsDelivr; Drive (optional) from googleapis.
        "worker-src 'self' blob:",
        "connect-src 'self' https://cdn.jsdelivr.net https://www.googleapis.com https://content.googleapis.com",
        "frame-src https://docs.google.com https://drive.google.com https://accounts.google.com",
      ],
      scriptDirective: {
        resources: ["'self'", "'wasm-unsafe-eval'", "https://apis.google.com", "https://accounts.google.com"],
      },
      styleDirective: {
        // Inline style attributes carry layout values (stack gaps, page sizes).
        resources: ["'self'", "https://accounts.google.com", { resource: "'unsafe-inline'", kind: "attribute" }],
      },
    },
  },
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
