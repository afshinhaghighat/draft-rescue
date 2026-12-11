# Changelog

All notable changes to this project are recorded here, one entry per release. Versions follow [Semantic Versioning](https://semver.org): fixes are patch releases and new features are minor releases. While the version is 0.x, breaking changes bump the minor version and are marked **Breaking:**. How releases are made is described in [RELEASING.md](RELEASING.md).

## [1.0.1](https://github.com/afshinhaghighat/draft-rescue/releases/tag/v1.0.1) - 2026-12-11

### Fixes and improvements

- Demo: refreshed color palette and typography. ([#5](https://github.com/afshinhaghighat/draft-rescue/pull/5))

## [1.0.0](https://github.com/afshinhaghighat/draft-rescue/releases/tag/v1.0.0) - 2026-12-03

### Added

- `createDraft()` controller: debounced, versioned draft snapshots in IndexedDB (Dexie), keyed by form and profile.
- Compare-and-swap writes on a monotonic revision, so tabs never overwrite each other silently.
- Cross-tab notifications over BroadcastChannel with `remote-newer` and `conflict` statuses and explicit `resolve('mine' | 'theirs')`.
- Restore or discard prompt (`recoverable` status); edits made before choosing are held.
- Schema versions with `migrate()`, and a `schema-mismatch` recovery notice for drafts that cannot be migrated.
- Storage failure handling: in-memory fallback with a `storage-unavailable` notice, `write-failed` notice with retry.
- `clear(revision)` for clear-on-submit that deletes only the submitted revision.
- `useDraftRescue()` React hook in `draft-rescue/react`.
- `createIndexedDBStorage()`, `createMemoryStorage()` and the `DraftStorage` interface for custom backends.
- ESM and CommonJS builds with TypeScript declarations.
- Live demo, Playwright end-to-end tests and an install smoke test.
