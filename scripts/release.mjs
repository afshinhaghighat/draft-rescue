/**
 * Publishes the current version: a v<version> tag and a GitHub Release whose
 * notes are the version's CHANGELOG.md entry, plus npm when publishing is on.
 *
 * Safe to run on every push to main. For each CHANGELOG.md entry without a
 * GitHub Release it creates one:
 *   - the current version is tagged at the commit being built (GITHUB_SHA);
 *   - an older version is released only if its v<version> tag already exists.
 *
 * Environment:
 *   GH_TOKEN      token for the GitHub CLI (the workflow's GITHUB_TOKEN)
 *   GITHUB_SHA    commit to tag (set by GitHub Actions; defaults to HEAD)
 *   NPM_PUBLISH   "true" to also publish to npm (needs NODE_AUTH_TOKEN)
 *
 * Usage: node scripts/release.mjs [--dry-run]
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dryRun = process.argv.includes("--dry-run");
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const repo = process.env.GITHUB_REPOSITORY ?? /github\.com[/:]([^/]+\/[^/.]+)/.exec(JSON.stringify(pkg.repository ?? ""))?.[1];
const sha = process.env.GITHUB_SHA ?? execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const run = (cmd, args) => execFileSync(cmd, args, { stdio: "inherit" });
const succeeds = (cmd, args) => {
  try {
    execFileSync(cmd, args, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};
const hasRelease = (tag) => succeeds("gh", ["api", `repos/${repo}/releases/tags/${tag}`]);
const hasTag = (tag) => succeeds("gh", ["api", `repos/${repo}/git/ref/tags/${tag}`]);

/** Every release entry in CHANGELOG.md, oldest first. Accepts "## [1.2.3](…) - date", "## [1.2.3] - date" and "## 1.2.3 · date". */
function releases(changelog) {
  const found = [];
  for (const part of changelog.split(/^## /m).slice(1)) {
    const version = /^\[?v?(\d+\.\d+\.\d+(?:-[\w.]+)?)\]?/.exec(part)?.[1];
    if (!version) continue;
    const notes = part
      .slice(part.indexOf("\n") + 1)
      .replace(/^\[[^\]]+\]: \S+$/gm, "")
      .trim();
    found.push({ version, notes });
  }
  return found.reverse();
}

if (process.env.NPM_PUBLISH === "true" && !pkg.private) {
  if (succeeds("npm", ["view", `${pkg.name}@${pkg.version}`, "version"])) {
    console.log(`${pkg.name}@${pkg.version} is already on npm.`);
  } else {
    console.log(`Publishing ${pkg.name}@${pkg.version} to npm`);
    if (!dryRun) run("npm", ["publish", "--provenance", "--access", "public"]);
  }
}

const notesDir = mkdtempSync(join(tmpdir(), "release-notes-"));
for (const { version, notes } of releases(readFileSync("CHANGELOG.md", "utf8"))) {
  const tag = `v${version}`;
  if (hasRelease(tag)) continue;
  const isCurrent = version === pkg.version;
  if (!isCurrent && !hasTag(tag)) {
    console.log(`Skipping ${tag}: no tag and not the current version.`);
    continue;
  }
  const notesFile = join(notesDir, `${tag}.md`);
  writeFileSync(notesFile, (notes || "No notes.") + "\n");
  const args = ["release", "create", tag, "--title", tag, "--notes-file", notesFile, `--latest=${isCurrent}`];
  if (isCurrent && !hasTag(tag)) args.push("--target", sha);
  if (version.includes("-")) args.push("--prerelease");
  console.log(`${dryRun ? "[dry run] " : ""}gh ${args.join(" ")}`);
  if (!dryRun) run("gh", args);
}
