# Draft Rescue 🛟

[![CI](https://github.com/afshinhaghighat/draft-rescue/actions/workflows/ci.yml/badge.svg)](https://github.com/afshinhaghighat/draft-rescue/actions/workflows/ci.yml)
[![demo](https://img.shields.io/badge/demo-live-facc15.svg)](https://afshinhaghighat.github.io/draft-rescue/)
[![types](https://img.shields.io/badge/types-TypeScript-3178c6.svg)](./src/types.ts)
[![license](https://img.shields.io/github/license/afshinhaghighat/draft-rescue.svg)](./LICENSE)

**Recover unfinished forms across refreshes, and settle conflicting drafts between browser tabs, without ever overwriting one silently.**

**[Live demo →](https://afshinhaghighat.github.io/draft-rescue/)** · [API reference](./docs/reference.md) · [Acceptance checks](./docs/acceptance.md) · [Changelog](./CHANGELOG.md)

[![Draft Rescue demo: two tabs edited the same cover letter, and the second tab shows both versions side by side with the differences highlighted](./docs/demo-tabs-conflict.png)](https://afshinhaghighat.github.io/draft-rescue/)

## What it is for

People lose work in forms all the time: a refresh, a crashed tab, a laptop that went to sleep, a session that expired. The usual fix is "autosave to `localStorage`", which brings new problems:

- Two tabs with the same form overwrite each other's draft, and the last keystroke wins.
- After a deploy the form's fields changed, and an old draft crashes the page or fills the wrong inputs.
- Private mode or a full disk makes storage throw, and the form stops working.
- After submitting, the draft is still there (or a debounced save brings it back).
- A shared computer shows one user's draft to the next user.

Draft Rescue is a small library (one dependency: [Dexie](https://dexie.org)) that handles these cases for you:

| Problem | What Draft Rescue does |
| --- | --- |
| Refresh or crash | Debounced snapshots in IndexedDB; on the next visit the user chooses **Restore** or **Discard**. |
| Two tabs, same form | Every write is compare-and-swap on a revision number. Tabs are told about newer revisions through `BroadcastChannel`. If both changed, the user sees both versions and picks one. |
| Form changed after a deploy | Each draft stores a `schemaVersion`. Older drafts go through your `migrate()`; drafts that cannot be migrated produce a recovery notice instead of an error. |
| Storage blocked or full | Falls back to memory for that tab and tells the user. Failed writes are kept and retried. |
| Submitted | `clear(revision)` deletes exactly the submitted revision, so a newer draft from another tab survives. Other forms are untouched. |
| Shared device | Drafts are keyed by form **and** profile (e.g. user id). |

It is framework agnostic, with a first-class React hook in `draft-rescue/react`.

## Install

```bash
npm install draft-rescue
# or: pnpm add draft-rescue · yarn add draft-rescue · bun add draft-rescue
```

React is an optional peer dependency (17, 18 or 19), only needed for `draft-rescue/react`. Draft Rescue runs in any modern browser (IndexedDB and BroadcastChannel are supported everywhere current); in Node or tests, add an IndexedDB polyfill such as [`fake-indexeddb`](https://www.npmjs.com/package/fake-indexeddb) or pass `createMemoryStorage()`.

## Quick start (React)

```tsx
import { useState } from 'react';
import { useDraftRescue } from 'draft-rescue/react';

type Ticket = { subject: string; message: string };
const empty: Ticket = { subject: '', message: '' };

export function TicketForm({ userId }: { userId: string }) {
  const [values, setValues] = useState<Ticket>(empty);
  const draft = useDraftRescue<Ticket>({ formId: 'support-ticket', profile: userId });

  const change = (patch: Partial<Ticket>) => {
    const next = { ...values, ...patch };
    setValues(next);
    draft.save(next); // debounced write to IndexedDB
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const revision = await draft.flush();   // make sure the latest values are saved
    await api.createTicket(values);          // your request
    await draft.clear(revision ?? undefined); // delete exactly what was submitted
    setValues(empty);
  };

  const { status } = draft;
  return (
    <form onSubmit={submit}>
      {status.type === 'recoverable' && (
        <p role="status">
          You have an unsaved draft from {new Date(status.draft.updatedAt).toLocaleString()}.
          <button type="button" onClick={() => setValues(draft.restore())}>Restore</button>
          <button type="button" onClick={() => draft.discard()}>Discard</button>
        </p>
      )}

      {status.type === 'remote-newer' && (
        <p role="status">
          This draft was updated in another tab.
          <button type="button" onClick={async () => setValues((await draft.resolve('theirs')).values)}>Load it</button>
        </p>
      )}

      {status.type === 'conflict' && (
        <div role="alert">
          You and another tab both edited this form. Mine: “{status.local.subject}”, other tab: “{status.remote.values.subject}”.
          <button type="button" onClick={() => draft.resolve('mine')}>Keep mine</button>
          <button type="button" onClick={async () => setValues((await draft.resolve('theirs')).values)}>Use theirs</button>
        </div>
      )}

      {draft.notice && <p role="alert">{draft.notice.message}</p>}

      <input value={values.subject} onChange={(e) => change({ subject: e.target.value })} />
      <textarea value={values.message} onChange={(e) => change({ message: e.target.value })} />
      <button disabled={status.type === 'conflict'}>Send</button>
    </form>
  );
}
```

The full demo source, including the side-by-side conflict view, is in [`demo/src/DraftCard.tsx`](./demo/src/DraftCard.tsx).

## Quick start (any framework)

```ts
import { createDraft } from 'draft-rescue';

const draft = createDraft<{ email: string }>({ formId: 'signup', profile: currentUser.id });
await draft.ready;

const { status } = draft.getSnapshot();
if (status.type === 'recoverable' && confirm('Restore your unsaved signup?')) {
  fillForm(draft.restore());
} else if (status.type === 'recoverable') {
  await draft.discard();
}

form.addEventListener('input', () => draft.update(readForm()));
draft.subscribe(() => render(draft.getSnapshot())); // status, notice, saving, revision...

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const revision = await draft.flush();
  await send(readForm());
  await draft.clear(revision ?? undefined);
});
```

## Worked example and expected output

[`examples/quickstart.mjs`](./examples/quickstart.mjs) walks through save, reload, a two-tab conflict, resolution and clear-on-submit. From a clean checkout:

```bash
git clone https://github.com/afshinhaghighat/draft-rescue.git
cd draft-rescue
npm install
npm run build
node examples/quickstart.mjs
```

Expected output:

```text
saved revision: 1
status after reload: recoverable { email: 'ada@example.com', message: 'Hello' }
conflict: conflict | mine: Hello from tab A | theirs: Hello from tab B
kept mine, discarded: Hello from tab B | revision: 3
cleared after submit: true
```

## How it works

```
 form input ──update()──▶ debounce ──▶ put(record, expectedRevision) ──▶ IndexedDB (Dexie)
                                             │  rw transaction:                │
                                             │  stored.revision == expected?   │
                                             │   yes → write revision+1        │
                                             │   no  → conflict (no write)     │
                                             ▼                                 │
                                  BroadcastChannel "saved"/"cleared" ──▶ other tabs
```

1. **Records.** One record per `[formId, profile]`: `{ formId, profile, revision, schemaVersion, updatedAt, tabId, values }`. See the [storage schema](./docs/reference.md#storage-schema).
2. **Saving.** `update(values)` is debounced (`debounceMs`, default 400). The write runs inside a Dexie read-write transaction that checks the stored revision equals the revision this tab last saw. This compare-and-swap is what guarantees no silent overwrite, even if `BroadcastChannel` is unavailable.
3. **Other tabs.** After each write a `saved` message goes out on `BroadcastChannel`. A tab with no unsaved edits moves to `remote-newer`; a tab with unsaved edits moves to `conflict` and stops writing until the user decides. See the [conflict rules](./docs/reference.md#conflict-resolution-rules).
4. **Loading.** On start the stored draft is read and, if needed, migrated. The status becomes `recoverable` and the user chooses. Edits made before choosing are held, not written.
5. **Submitting.** `clear(revision)` deletes the record only while it is still at that revision and tells other tabs.
6. **Failures.** Storage that cannot open triggers a `storage-unavailable` notice and an in-memory fallback. A failed write triggers `write-failed`, keeps the values and retries on the next save. Unreadable drafts trigger `schema-mismatch` with the raw record attached so you can offer a copy.

## API at a glance

| | |
| --- | --- |
| `createDraft<T>(options)` | Create a controller for one form. |
| `useDraftRescue<T>(options)` | React hook: the snapshot plus `save`, `flush`, `restore`, `discard`, `resolve`, `clear`, `dismissNotice`. |
| `controller.update(values)` | Record new values (debounced write). |
| `controller.flush()` | Write now. Resolves with the saved revision or `null`. |
| `controller.restore()` / `discard()` | Answer the `recoverable` prompt. |
| `controller.resolve('mine' \| 'theirs')` | Settle `conflict` or `remote-newer`. Returns `{ values, discarded }`. |
| `controller.clear(revision?)` | Delete the submitted revision after a successful submit. |
| `controller.getSnapshot()` / `subscribe(fn)` | Read state: `status`, `revision`, `dirty`, `saving`, `lastSavedAt`, `notice`, `persistent`. |
| `createIndexedDBStorage()` / `createMemoryStorage()` | Built-in backends, or implement `DraftStorage` yourself. |

Options: `formId` (required), `profile` (`"default"`), `schemaVersion` (`1`), `migrate`, `debounceMs` (`400`), `dbName` (`"draft-rescue"`), `storage`, `channel` (`true`), `tabId`, `now`. Everything is documented in the **[reference](./docs/reference.md)**, including migration and clear-on-submit recipes.

## Demo

**<https://afshinhaghighat.github.io/draft-rescue/>**

The demo is a guided tour with one interactive section per capability, each next to a live **storage inspector** that shows the IndexedDB records and the BroadcastChannel messages as they happen:

1. **Refresh-proof.** Type, press ⟳ in the demo window (or reload the page), then restore or start fresh.
2. **Multi-tab safe.** Two side-by-side "tabs" edit the same cover letter. Tab B is told about Tab A's save, and if it keeps typing it gets both versions side by side with the differences highlighted. It works the same across real tabs.
3. **Clear on submit.** Submit the ticket and watch only its record disappear; the shipping address draft stays.
4. **Survives deploys.** Switch between three releases of a form: release 2 migrates release 1 drafts, release 3 forgot its migration and shows a recovery notice with a download of the raw draft.
5. **Graceful failure.** Switches that block IndexedDB or fill the disk, so you can see the notices and the retry.
6. **Profile scoped.** Switch between Alice, Bob and Guest on a shared computer.

Run it locally with `npm run demo:dev`.

## Development

```bash
npm install
npm test             # unit tests (Vitest + fake-indexeddb, real BroadcastChannel)
npm run test:e2e     # browser tests (Playwright, builds and serves the demo)
npm run typecheck
npm run build        # ESM + CJS + .d.ts in dist/
npm run smoke        # packs the library and installs it into a clean consumer project
npm run demo:dev
```

The [acceptance checks](./docs/acceptance.md) explain which test proves each requirement and how to reproduce them by hand.

## Known limitations

- **Same origin only.** IndexedDB and BroadcastChannel are per origin; drafts do not sync across devices or browsers. That is on purpose: drafts stay on the device.
- **Not encrypted.** Drafts sit in IndexedDB in plain form like any site data. Do not autosave passwords, card numbers or other secrets; leave those fields out of `values`.
- **Values must be structured-cloneable.** Plain objects, arrays, dates, `Blob`s and `File`s work; functions and class instances lose their prototype.
- **Whole-draft resolution.** Conflicts are resolved by picking one version. Field-level merging is left to your UI (both versions are given to you).
- **Unreadable drafts are replaced by the next save.** After a `schema-mismatch` notice the raw record is in `notice.record`; offer a copy before the user continues if the data matters.
- **Storage eviction.** Browsers may evict site data under storage pressure unless [persistent storage](https://developer.mozilla.org/docs/Web/API/StorageManager/persist) is granted.

## Changelog and versions

Every merged change is logged in [CHANGELOG.md](CHANGELOG.md), and each version is tagged with a [GitHub release](https://github.com/afshinhaghighat/draft-rescue/releases). Fixes are patch releases and new features are minor releases; while the version is 0.x, a breaking change is a minor release marked **Breaking:** in the changelog. Each pull request adds a changeset (`npx changeset`); see [RELEASING.md](RELEASING.md).

## License

[MIT](./LICENSE) © [Afshin Haghighatnia](https://afshin.dev)
