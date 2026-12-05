/// <reference types="astro/client" />

/** Full git SHA of the build, set in astro.config.mjs (empty if unknown). */
declare const __BUILD_COMMIT__: string;

interface ImportMetaEnv {
  readonly PUBLIC_SITE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
