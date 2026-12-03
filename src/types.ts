/**
 * A single persisted draft. One record exists per `(formId, profile)` pair.
 *
 * Records are written with compare-and-swap semantics: a write only succeeds
 * when the stored `revision` equals the revision the writer last saw, so two
 * tabs can never silently overwrite each other.
 */
export interface DraftRecord<T = unknown> {
  /** Stable identifier of the form, e.g. `"checkout"` or `"ticket:new"`. */
  formId: string;
  /** Local profile scope, e.g. a user id. Drafts never leak across profiles. */
  profile: string;
  /** Monotonic revision. Starts at 1 and increases by 1 on every write. */
  revision: number;
  /** Version of the shape of `values`, used for migrations. */
  schemaVersion: number;
  /** Epoch milliseconds of the write. */
  updatedAt: number;
  /** Identifier of the tab that wrote this revision. */
  tabId: string;
  /** The form values. Must be structured-cloneable. */
  values: T;
}

/** Result of a compare-and-swap write. */
export type PutResult<T> =
  | { ok: true; record: DraftRecord<T> }
  | { ok: false; current: DraftRecord<T> };

/**
 * Pluggable persistence backend. The default is IndexedDB through Dexie
 * ({@link createIndexedDBStorage}); {@link createMemoryStorage} is useful for
 * tests, SSR and as the automatic fallback when IndexedDB is unavailable.
 */
export interface DraftStorage {
  /** Human readable name, used in notices. */
  readonly kind: string;
  /** True when drafts survive a page reload. */
  readonly persistent: boolean;
  /** Open the backend. Rejects when the backend cannot be used. */
  open(): Promise<void>;
  get<T>(formId: string, profile: string): Promise<DraftRecord<T> | undefined>;
  /**
   * Write `record` only if the stored revision equals `expectedRevision`
   * (a missing record matches any expected revision). The stored record gets
   * `revision = max(expectedRevision, stored?.revision ?? 0) + 1`.
   */
  put<T>(record: Omit<DraftRecord<T>, 'revision'>, expectedRevision: number): Promise<PutResult<T>>;
  /**
   * Delete the record only if its revision equals `revision`.
   * Resolves `true` when a record was deleted.
   */
  delete(formId: string, profile: string, revision: number): Promise<boolean>;
  /** List every draft stored for a profile. */
  list(profile: string): Promise<DraftRecord<unknown>[]>;
  close(): void;
}

export type DraftStatus<T> =
  /** Opening storage and looking for a saved draft. */
  | { type: 'loading' }
  /** Nothing to recover. Edits are saved as they happen. */
  | { type: 'ready' }
  /** A saved draft was found on load. Call `restore()` or `discard()`. */
  | { type: 'recoverable'; draft: DraftRecord<T> }
  /**
   * Another tab saved a newer revision while this tab had no unsaved edits.
   * Call `resolve('theirs')` to load it or `resolve('mine')` to keep this tab's values.
   */
  | { type: 'remote-newer'; remote: DraftRecord<T> }
  /**
   * Both this tab and another tab changed the draft. Nothing is written until
   * `resolve('mine' | 'theirs')` is called.
   */
  | { type: 'conflict'; local: T; remote: DraftRecord<T> };

export type DraftNoticeKind =
  /** IndexedDB could not be opened. Drafts are kept in memory for this tab only. */
  | 'storage-unavailable'
  /** A write failed (quota, eviction, private mode...). Values are kept in memory and retried. */
  | 'write-failed'
  /** A saved draft could not be migrated to the current schema. It was not restored. */
  | 'schema-mismatch'
  /** Another tab submitted and cleared the draft this tab was showing. */
  | 'cleared-elsewhere';

export interface DraftNotice {
  kind: DraftNoticeKind;
  message: string;
  error?: unknown;
  /** For `schema-mismatch`: the raw record that could not be restored. */
  record?: DraftRecord<unknown>;
}

export interface DraftSnapshot<T> {
  status: DraftStatus<T>;
  /** Last revision this tab knows is persisted (0 when none). */
  revision: number;
  /** True when there are edits not yet written to storage. */
  dirty: boolean;
  /** True while a write is in flight. */
  saving: boolean;
  /** Epoch ms of the last successful write from this tab. */
  lastSavedAt: number | null;
  /** The most recent problem or event worth telling the user about. */
  notice: DraftNotice | null;
  /** False when running on the in-memory fallback. */
  persistent: boolean;
}

export type Migrate = (values: unknown, fromVersion: number) => unknown | Promise<unknown>;

export interface DraftOptions {
  /** Stable identifier of the form. */
  formId: string;
  /** Local profile scope (user id, tenant...). Defaults to `"default"`. */
  profile?: string;
  /** Current version of the values shape. Defaults to `1`. */
  schemaVersion?: number;
  /**
   * Upgrade values written by an older schema. Called once per stored draft
   * whose `schemaVersion` is lower than the current one. Throw to reject the
   * draft; the user then sees a `schema-mismatch` notice.
   */
  migrate?: Migrate;
  /** Debounce for `update()` in milliseconds. Defaults to `400`. */
  debounceMs?: number;
  /** IndexedDB database name. Defaults to `"draft-rescue"`. */
  dbName?: string;
  /** Custom backend. Defaults to IndexedDB with an in-memory fallback. */
  storage?: DraftStorage;
  /**
   * Cross-tab notifications through BroadcastChannel. `true` (default) uses a
   * channel derived from `dbName`; a string picks the channel name; `false` disables it.
   */
  channel?: boolean | string;
  /** Identifier of this tab. Generated when omitted. */
  tabId?: string;
  /** Clock, overridable in tests. */
  now?: () => number;
}

export type ResolveChoice = 'mine' | 'theirs';

export interface ResolveResult<T> {
  /** The values the form should now display. */
  values: T;
  /** The values that lost, so the UI can offer an undo or a copy. */
  discarded: T;
}
