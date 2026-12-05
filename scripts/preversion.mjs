/*
 * Runs before `npm version <patch|minor|major>` (see package.json). A
 * release is cut only from an up-to-date main, so the tag always points at
 * a commit that is already on GitHub's main. npm itself refuses to run with
 * uncommitted changes.
 */
import { execFileSync } from "node:child_process";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const fail = (message) => {
  console.error(`\nRelease stopped: ${message}\n`);
  process.exit(1);
};

const branch = git("rev-parse", "--abbrev-ref", "HEAD");
if (branch !== "main") fail(`releases are cut from main, and this is ${branch}. Run: git switch main`);

git("fetch", "--quiet", "--tags", "origin", "main");
const [behind, ahead] = git("rev-list", "--left-right", "--count", "origin/main...HEAD").split(/\s+/).map(Number);
if (behind) fail(`main is ${behind} commit(s) behind origin/main. Run: git pull --ff-only`);
if (ahead) fail(`main has ${ahead} commit(s) that aren't on origin/main. Push or drop them first.`);
