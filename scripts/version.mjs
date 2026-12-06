/**
 * Applies pending changesets: bumps the version in package.json and writes the
 * new release entry in CHANGELOG.md.
 *
 * Changesets inserts the entry right under the file's first line. This script
 * then moves it below the introduction, links the heading to its GitHub
 * Release, dates it and renames the groups (Features, Fixes and improvements,
 * Breaking changes).
 *
 * Usage: npm run version-packages   (needs GITHUB_TOKEN for pull request links)
 * The Release workflow runs it inside the "Version packages" pull request.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const pkg = () => JSON.parse(readFileSync("package.json", "utf8"));
const repo = /github\.com[/:]([^/]+\/[^/.]+)/.exec(JSON.stringify(pkg().repository ?? ""))?.[1] ?? process.env.GITHUB_REPOSITORY;
const before = pkg().version;
const oldChangelog = readFileSync("CHANGELOG.md", "utf8");
execFileSync("npx", ["changeset", "version"], { stdio: "inherit" });
const version = pkg().version;
if (version === before) {
  console.log(`No version change (still ${version}).`);
  process.exit(0);
}

// Changesets inserts its entry right after the first line break of the old file.
const newChangelog = readFileSync("CHANGELOG.md", "utf8");
const cut = oldChangelog.indexOf("\n") + 1;
const inserted = newChangelog.slice(cut, cut + newChangelog.length - oldChangelog.length);
if (newChangelog.slice(0, cut) + newChangelog.slice(cut + inserted.length) !== oldChangelog) throw new Error("Unexpected CHANGELOG.md layout after changeset version");
const block = inserted.split("\n");
const start = block.findIndex((line) => line.trim() === `## ${version}`);
if (start === -1) throw new Error(`CHANGELOG.md has no "## ${version}" entry`);

const titles = { "### Major Changes": "### Breaking changes", "### Minor Changes": "### Features", "### Patch Changes": "### Fixes and improvements" };
const date = new Date().toISOString().slice(0, 10);
const heading = repo ? `## [${version}](https://github.com/${repo}/releases/tag/v${version}) - ${date}` : `## ${version} - ${date}`;
const entry = [heading, ...block.slice(start + 1).map((line) => titles[line.trim()] ?? line)];
while (entry.at(-1)?.trim() === "") entry.pop();

const rest = oldChangelog.split("\n");
// Put the entry above the newest older release, so any introduction stays on top.
let at = rest.findIndex((line, i) => i > 0 && line.startsWith("## "));
if (at === -1) at = rest.length;
const out = [...rest.slice(0, at), ...entry, "", ...rest.slice(at)].join("\n").replace(/\n{3,}/g, "\n\n");
writeFileSync("CHANGELOG.md", out.endsWith("\n") ? out : out + "\n");
console.log(`Versioned ${before} → ${version} and updated CHANGELOG.md.`);
