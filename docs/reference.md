# Draft Rescue reference

- [Storage schema](#storage-schema)
- [Lifecycle and statuses](#lifecycle-and-statuses)
- [Conflict resolution rules](#conflict-resolution-rules)
- [Migrations](#migrations)
- [Clear on submit](#clear-on-submit)
- [Failures and notices](#failures-and-notices)
- [API](#api)
- [Custom storage](#custom-storage)
- [Testing your forms](#testing-your-forms)

## Storage schema

Drafts live in IndexedDB, database `draft-rescue` (configurable with `dbName`), object store `drafts`.

| Dexie schema | `'[formId+profile], profile, updatedAt'` (database version 1) |
| --- | --- |
| Primary key | compound `[formId, profile]`: exactly one draft per form per profile |
| Indexes | `profile` (list all drafts of a user), `updatedAt` |

Each record:

```ts
interface DraftRecord<T> {
  formId: string;        // e.g. "support-ticket"
  profile: string;       // e.g. a user id; "default" when not set
  revision: number;      // 1, 2, 3... increases on every write, never reused
  schemaVersion: number; // shape version of `values`
  updatedAt: number;     // epoch ms
  tabId: string;         // which tab wrote this revision
  values: T;             // your form values (structured-cloneable)
}
```

Example, as seen in DevTools → Application → IndexedDB:

```json
{
  "formId": "support-ticket",
  "profile": "alice",
  "revision": 3,
  "schemaVersion": 2,
  "updatedAt": 1796340012345,
  "tabId": "5b0e7d0c-2f1e-4f4e-9a52-1f0c1c3c2e11",
  "values": { "subject": "Invoice #4411 wrong VAT rate", "category": "Billing", "message": "…" }
}
```

**Choosing a profile.** Use something that identifies the person on this device: the signed-in user id, or `"anonymous"` before sign-in. On sign-out you can remove a user's drafts with `createIndexedDBStorage().list(profile)` followed by `delete()` for each record.

**Revisions.** A write succeeds only if the stored revision equals the revision the writer last saw (`expectedRevision`). The new revision is `max(expected, stored) + 1`. When a record was deleted (submitted elsewhere) a write is allowed and continues from the writer's revision, so numbers stay monotonic from that tab's point of view.

**BroadcastChannel.** Channel name `draft-rescue:<dbName>` (configurable with `channel`). Messages:

```ts
{ source: 'draft-rescue', type: 'saved' | 'cleared', formId, profile, revision, tabId }
```

Messages carry no form values; tabs read the record from IndexedDB.

## Lifecycle and statuses

`snapshot.status.type` is one of:

| Status | Meaning | What the UI should do |
| --- | --- | --- |
| `loading` | Opening storage, reading the saved draft. | Disable the form or show a skeleton. |
| `ready` | Normal editing. `update()` writes after the debounce. | Show the form. Optionally show `saving` / `lastSavedAt`. |
| `recoverable` | A saved draft was found (`status.draft`). Edits are held, not written. | Offer **Restore** (`restore()`) and **Discard** (`discard()`). |
| `remote-newer` | Another tab saved `status.remote`; this tab had no unsaved edits. | Offer **Load it** (`resolve('theirs')`) or **Keep mine** (`resolve('mine')`). Typing turns this into `conflict`. |
| `conflict` | Both tabs changed the draft: `status.local` vs `status.remote`. Nothing is written. | Show both, offer `resolve('mine')` / `resolve('theirs')`. Block submit. |

```
loading ──▶ recoverable ──restore()/discard()──▶ ready
   └──────────────────────────────────────────▶ ready ──other tab saves──▶ remote-newer ──resolve()──▶ ready
                                                  │                          │ update()
                                                  └─other tab saves while ───▶ conflict ──resolve()──▶ ready
                                                    this tab has edits
```

Other snapshot fields: `revision` (last revision this tab knows is stored), `dirty` (unsaved edits exist), `saving`, `lastSavedAt`, `notice`, `persistent` (false on the memory fallback).

## Conflict resolution rules

1. **No write without the expected revision.** Every write is a compare-and-swap inside one IndexedDB read-write transaction. If another tab wrote first, the write is refused and the tab enters `conflict`. This holds even without BroadcastChannel (old Safari, `channel: false`).
2. **Unsaved edits are never discarded by a remote change.** When a `saved` message arrives and this tab is `dirty`, it enters `conflict` and cancels its pending write.
3. **A clean tab is told, not overwritten.** When this tab has nothing unsaved, it enters `remote-newer`. The form keeps showing what it shows until the user picks.
4. **Only the user resolves.** `resolve('theirs')` adopts the remote record without writing. `resolve('mine')` writes this tab's values on top of the remote revision. If a third write happened in between, the write is refused again and a fresh `conflict` appears.
5. **The loser is handed back.** `resolve()` returns `{ values, discarded }` so you can offer undo, a diff, or "copy the other version".
6. **Recoverable drafts stay fresh.** If another tab saves while this tab shows the Restore prompt, the prompt is updated to the newest revision. Discard deletes only the revision shown; if a newer one arrived meanwhile it is shown instead of being deleted.
7. **Profiles never conflict.** Different profiles use different keys.

## Migrations

Bump `schemaVersion` whenever the shape of `values` changes and provide `migrate(values, fromVersion)`. It runs once per stored draft whose version is lower than the current one (also for drafts written by other tabs still running the old code).

```ts
const draft = createDraft<TicketV3>({
  formId: 'support-ticket',
  schemaVersion: 3,
  migrate(values, from) {
    let v = values as any;
    if (from < 2) v = { subject: v.subject, message: v.body };        // v1 → v2: body renamed
    if (from < 3) v = { ...v, category: v.category ?? 'General' };     // v2 → v3: new field
    return v;
  },
});
```

Rules:

- `migrate` may be async. It receives a copy, so mutating it is safe.
- Throw to reject a draft. The user then gets a `schema-mismatch` notice whose `record` holds the raw stored data.
- Without `migrate`, any draft with a lower version produces `schema-mismatch`.
- A draft with a **higher** version (written by a newer deploy in another tab) is never downgraded. It produces `schema-mismatch`.
- After a `schema-mismatch` on load, the controller continues from that record's revision, so the next save replaces the unreadable draft. Offer the user a copy of `notice.record.values` first if the content matters.

## Clear on submit

```ts
const revision = await draft.flush();     // 1. save the latest values, get their revision
await api.submit(values);                 // 2. your request; on error, keep the draft
await draft.clear(revision ?? undefined); // 3. delete exactly that revision
```

- `clear(revision)` deletes the record only while it is still at `revision`. If another tab saved a newer revision during the request, that newer draft survives and `clear` resolves `false`.
- `clear()` without an argument uses the last revision this tab saved.
- `clear` cancels this tab's pending debounced write, so a late save cannot bring the draft back.
- Other forms (different `formId`) and other profiles are untouched.
- Other tabs showing the same form get a `cleared-elsewhere` notice.
- Do not call `clear` when the request fails; the draft is exactly what you want to keep.

Several forms on one page:

```tsx
const contact = useDraftRescue<Contact>({ formId: 'contact', profile });
const billing = useDraftRescue<Billing>({ formId: 'billing', profile });
// Submitting contact clears only "contact"; "billing" stays recoverable.
```

## Failures and notices

`snapshot.notice` holds the latest problem or event (`dismissNotice()` clears it):

| `notice.kind` | When | Behaviour |
| --- | --- | --- |
| `storage-unavailable` | IndexedDB is missing or `open()` rejected (private mode, blocked site data, broken profile). | Falls back to `createMemoryStorage()` for this tab. `persistent` becomes `false`. Drafts survive only until the tab closes. |
| `write-failed` | A write threw (`QuotaExceededError`, eviction, I/O error). | Values stay in memory, `dirty` stays `true`, the next `update()`/`flush()` retries. Cleared after a successful write. |
| `schema-mismatch` | A stored draft could not be migrated (see above). | Not restored. `notice.record` has the raw record. |
| `cleared-elsewhere` | Another tab submitted and cleared this form. | Informational. |

`notice.message` is a human-readable sentence you can show as is; `notice.error` has the original error.

## API

### `createDraft<T>(options): DraftController<T>`

| Option | Type | Default | |
| --- | --- | --- | --- |
| `formId` | `string` | required | Stable id of the form. |
| `profile` | `string` | `"default"` | Local profile scope. |
| `schemaVersion` | `number` | `1` | Version of the values shape. |
| `migrate` | `(values, fromVersion) => unknown \| Promise<unknown>` | none | Upgrade older drafts. |
| `debounceMs` | `number` | `400` | Delay after the last `update()`. |
| `dbName` | `string` | `"draft-rescue"` | IndexedDB database name. |
| `storage` | `DraftStorage` | IndexedDB, memory fallback | Custom backend. |
| `channel` | `boolean \| string` | `true` | BroadcastChannel on/off or its name. |
| `tabId` | `string` | random UUID | Id of this tab. |
| `now` | `() => number` | `Date.now` | Clock for tests. |

Controller members: `ready`, `getSnapshot()`, `subscribe(listener)`, `update(values)`, `flush()`, `restore()`, `discard()`, `resolve(choice)`, `clear(revision?)`, `dismissNotice()`, `destroy()`, plus `formId`, `profile`, `tabId`.

- `restore()` throws unless status is `recoverable`. `discard()` rejects unless status is `recoverable`.
- `resolve()` throws unless status is `conflict` or `remote-newer`. `resolve('mine')` in `remote-newer` needs values from a prior `update()` (call `update(currentValues)` first if the user never typed in this tab).
- `destroy()` does not write pending edits; call `flush()` first if you need them (for example on `pagehide`).

### `useDraftRescue<T>(options)` (from `draft-rescue/react`)

Same options. Returns the snapshot fields (`status`, `revision`, `dirty`, `saving`, `lastSavedAt`, `notice`, `persistent`) and `controller`, `save(values)`, `flush()`, `restore()`, `discard()`, `resolve(choice)`, `clear(revision?)`, `dismissNotice()`.

A new controller is created when `formId`, `profile`, `dbName`, `schemaVersion` or `storage` change; it is destroyed on unmount. Safe in React StrictMode. During SSR the hook reports `loading`.

## Custom storage

Implement `DraftStorage` to store drafts elsewhere (an encrypted store, OPFS, a test double):

```ts
interface DraftStorage {
  readonly kind: string;
  readonly persistent: boolean;
  open(): Promise<void>;
  get<T>(formId: string, profile: string): Promise<DraftRecord<T> | undefined>;
  put<T>(record: Omit<DraftRecord<T>, 'revision'>, expectedRevision: number): Promise<PutResult<T>>;
  delete(formId: string, profile: string, revision: number): Promise<boolean>;
  list(profile: string): Promise<DraftRecord<unknown>[]>;
  close(): void;
}
```

`put` must be atomic: refuse with `{ ok: false, current }` when a stored record exists whose revision differs from `expectedRevision`, otherwise store `revision = max(expectedRevision, stored?.revision ?? 0) + 1`. `delete` must delete only when the stored revision matches.

## Testing your forms

- In Vitest/Jest add `import 'fake-indexeddb/auto'` to a setup file, or pass `storage: createMemoryStorage()`.
- Simulate two tabs by creating two controllers with the same `dbName` (or the same `createMemoryStorage(sharedMap)` map). Node 18+ has a global `BroadcastChannel`.
- Use a small `debounceMs` or call `flush()` instead of waiting.
- See [`test/controller.test.ts`](../test/controller.test.ts) and [`e2e/draft-rescue.spec.ts`](../e2e/draft-rescue.spec.ts) for complete examples.
