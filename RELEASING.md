# Releasing

This project uses [Changesets](https://github.com/changesets/changesets). Every merged change is logged in [CHANGELOG.md](CHANGELOG.md) and released under a version number.

## Choosing the bump

| Bump | Use it for |
| --- | --- |
| `patch` | Fixes, accessibility and visual tuning, docs, demo and example changes |
| `minor` | New features and options. While the version is 0.x, also breaking changes: start the summary with `**Breaking:**` and say how to migrate |
| `major` | Only for a big, deliberate step, such as a stable 1.0 or a redesign that breaks most users. Never pick it by default |

When a release has several changesets, the highest bump wins.

## Day to day

1. In each pull request, run `npx changeset`, pick the bump and write one line for the changelog. Commit the file it creates in `.changeset/`.
2. Merge the pull request to `main`. The Release workflow opens or updates a **Version packages** pull request with the new version and the new entry at the top of `CHANGELOG.md`.
3. Merge **Version packages** when you want to cut the release. The workflow then tags `v<version>` and publishes a GitHub Release with the changelog entry as its notes.

CI fails a pull request without a changeset. Add the `skip-changeset` label for the rare exception.

## Scripts

- `npm run version-packages` (`scripts/version.mjs`): applies the changesets, bumps `package.json` and writes the dated changelog entry. It needs `GITHUB_TOKEN` to link each change to its pull request.
- `npm run release` (`scripts/release.mjs`): creates the tag and GitHub Release for every changelog entry that has none yet, and publishes to npm when `NPM_PUBLISH=true`. Safe to run again; `--dry-run` shows what it would do.

## npm publishing (maintainer, once)

1. Create an npm **automation** token with publish access and add it as the repository secret `NPM_TOKEN`.
2. Set the repository variable `NPM_PUBLISH` to `true` (Settings → Secrets and variables → Actions → Variables).

The next merged **Version packages** pull request then publishes to npm with provenance as well. To publish the current version right away, run the Release workflow by hand (Actions → Release → Run workflow).

## Repository setting

The Release workflow opens pull requests, so Settings → Actions → General → Workflow permissions must allow GitHub Actions to create pull requests.
