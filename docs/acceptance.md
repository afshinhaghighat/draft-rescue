# Acceptance checks

Every requirement of the project maps to an automated test. CI runs all of them on every push ([workflow](../.github/workflows/ci.yml)).

| Requirement | Automated check | By hand in the [demo](https://afshinhaghighat.github.io/draft-rescue/) |
| --- | --- | --- |
| Persist debounced, versioned snapshots by form and local profile key | `test/controller.test.ts` › *persistence*; `e2e` › *restores an unfinished form after a reload*, *drafts are scoped per profile* | Section 01: type, wait for "Saved", press ⟳, Restore. Section 06: switch to Bob: no draft. |
| Detect newer revisions across tabs and show recovery or conflict choices | `test/controller.test.ts` › *multiple tabs*; `e2e` › *conflicting tabs get explicit choices…*, *works across real browser tabs* | Section 02: type in Tab A, then in Tab B. |
| Conflicting tabs show explicit choices and neither draft is silently overwritten | `shows a conflict when both tabs edited, and never overwrites silently`, `detects conflicts through compare-and-swap even without BroadcastChannel`; e2e conflict test | Tab B shows both versions with differences highlighted; the inspector shows nothing was written until you click. |
| Storage-failure handling | `falls back to memory with a notice when storage cannot open`, `reports a failed write, keeps the values and retries`; e2e *handles blocked storage and failed writes with notices* | Section 05: flip **Block IndexedDB** or **Fill the disk**. |
| Schema failure shows a recovery notice | `shows a recovery notice when a draft cannot be migrated`, `refuses drafts written by a newer schema`, `migrates older drafts`; e2e *migrates an old draft and reports one it cannot read* | Section 04: write on release 1, switch to release 2, then release 3. |
| Submitting one form clears its saved draft while a second form remains intact | `clears the submitted form and leaves another form intact`, `only clears the submitted revision…`, `cancels a pending debounced write…`; e2e *submitting one form clears its draft…* | Section 03: fill both forms, send the ticket, watch the inspector. |
| Typed API, versioned package, install smoke test in a clean consumer | `npm run smoke` (ESM, CommonJS and strict TypeScript consumers of the packed tarball) | n/a |
| Documented quickstart works from a clean checkout | `node examples/quickstart.mjs` in CI, compared with the README output | Follow the README. |

## Reproduce locally

```bash
git clone https://github.com/afshinhaghighat/draft-rescue.git
cd draft-rescue
npm ci
npm run typecheck
npm test                      # 19 unit tests
npx playwright install chromium   # first time only
npm run test:e2e              # 8 browser tests against the built demo
npm run smoke                 # pack + install into a clean consumer
npm run build && node examples/quickstart.mjs
```
