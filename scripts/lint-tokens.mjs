// Fails when a stylesheet or component bypasses the design tokens.
// Rules (outside src/styles/tokens.css):
//   - no hex colours, rgb()/hsl() literals
//   - font-size must use var(--text-*) or relative units (em, %)
//   - z-index must use var(--layer-*) (0, 1 and -1 allowed for local stacking)
//   - no !important outside the utilities layer
// Add `token-exempt` in a comment on the same line for a justified exception.
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const src = join(root, "src");
const allowFiles = new Set(["src/styles/tokens.css", "src/styles/fonts.css"]);

const rules = [
  { name: "raw colour", test: (l) => /#[0-9a-fA-F]{3,8}\b/.test(l) && !/url\(#|href="#|#[0-9]+\b(?![0-9a-fA-F])/.test(l) && /:\s*[^;]*#[0-9a-fA-F]{3,8}\b/.test(l) },
  { name: "raw colour function", test: (l) => /\b(rgba?|hsla?)\(\s*\d/.test(l) },
  { name: "literal font-size", test: (l) => /font-size:\s*[\d.]+(px|rem)\b/.test(l) },
  { name: "literal z-index", test: (l) => /z-index:\s*(?!-?[01]\s*;|var\()-?\d+/.test(l) },
  { name: "!important", test: (l, file) => /!important/.test(l) && !file.endsWith("base.css") },
];

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else if (/\.(css|svelte|astro)$/.test(entry.name)) yield path;
  }
}

function styleLines(file, text) {
  // For components only lint inside <style> blocks and style="" attributes.
  if (file.endsWith(".css")) return text.split("\n").map((line, i) => [i + 1, line]);
  const out = [];
  let inStyle = false;
  text.split("\n").forEach((line, i) => {
    if (/<style[\s>]/.test(line)) inStyle = true;
    if (inStyle || /style="/.test(line)) out.push([i + 1, line]);
    if (/<\/style>/.test(line)) inStyle = false;
  });
  return out;
}

const problems = [];
for await (const path of walk(src)) {
  const file = relative(root, path);
  if (allowFiles.has(file)) continue;
  const text = await readFile(path, "utf8");
  for (const [n, line] of styleLines(file, text)) {
    if (line.includes("token-exempt")) continue;
    for (const rule of rules) {
      if (rule.test(line, file)) problems.push(`${file}:${n}  ${rule.name}  ${line.trim()}`);
    }
  }
}

if (problems.length) {
  console.error(`Design-token lint: ${problems.length} problem(s)\n`);
  for (const p of problems) console.error("  " + p);
  console.error("\nUse a token from src/styles/tokens.css, or mark a justified exception with `token-exempt`.");
  process.exit(1);
}
console.log("Design-token lint: clean");
