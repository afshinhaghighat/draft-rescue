import { createIndexedDBStorage, createMemoryStorage } from './storage';
import type {
  DraftNotice,
  DraftOptions,
  DraftRecord,
  DraftSnapshot,
  DraftStatus,
  DraftStorage,
  ResolveChoice,
  ResolveResult,
} from './types';

/** Message exchanged between tabs over BroadcastChannel. */
export interface DraftBroadcast {
  source: 'draft-rescue';
  type: 'saved' | 'cleared';
  formId: string;
  profile: string;
  revision: number;
  tabId: string;
}

export interface DraftController<T> {
  readonly formId: string;
  readonly profile: string;
  readonly tabId: string;
  /** Resolves once storage is open and the saved draft (if any) is loaded. */
  readonly ready: Promise<void>;
  getSnapshot(): DraftSnapshot<T>;
  /** Subscribe to snapshot changes. Returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
  /** Record the latest form values. Written after `debounceMs` of inactivity. */
  update(values: T): void;
  /**
   * Write pending values now. Resolves with the persisted revision, or `null`
   * when nothing could be written (no storage, waiting for a decision, or a
   * conflict was detected).
   */
  flush(): Promise<number | null>;
  /** Accept the recoverable draft. Returns the values to put in the form. */
  restore(): T;
  /** Reject the recoverable draft and delete it from storage. */
  discard(): Promise<void>;
  /** Settle a `conflict` or `remote-newer` status. */
  resolve(choice: ResolveChoice): Promise<ResolveResult<T>>;
  /**
   * Call after a successful submit. Deletes the stored draft only if it is
   * still at `revision` (defaults to the last revision this tab saved), so a
   * newer draft from another tab is never lost. Cancels unsaved edits in this tab.
   * Resolves `true` when a record was deleted.
   */
  clear(revision?: number): Promise<boolean>;
  dismissNotice(): void;
  /** Stop timers, close the channel and release storage. Pending edits are not written. */
  destroy(): void;
}

const DEFAULT_DB = 'draft-rescue';

const randomId = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `tab-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;

const errorMessage = (error: unknown) =>
  error instanceof Error ? `${error.name}: ${error.message}` : String(error);

// Default IndexedDB storages are shared per database name so several forms on
// one page reuse a single connection.
const shared = new Map<string, { storage: DraftStorage; opening: Promise<void>; refs: number }>();

function acquireDefaultStorage(dbName: string) {
  let entry = shared.get(dbName);
  if (!entry) {
    const storage = createIndexedDBStorage({ dbName });
    entry = { storage, opening: storage.open(), refs: 0 };
    // Do not cache a broken backend: a later controller should try again.
    entry.opening.catch(() => shared.delete(dbName));
    shared.set(dbName, entry);
  }
  entry.refs += 1;
  const acquired = entry;
  return {
    storage: acquired.storage,
    opening: acquired.opening,
    release() {
      acquired.refs -= 1;
      if (acquired.refs <= 0 && shared.get(dbName) === acquired) {
        shared.delete(dbName);
        acquired.storage.close();
      }
    },
  };
}

/**
 * Create a draft controller for one form. Framework agnostic; the React hook
 * in `draft-rescue/react` is a thin wrapper around it.
 *
 * @example
 * const draft = createDraft<{ email: string }>({ formId: 'signup', profile: userId });
 * await draft.ready;
 * if (draft.getSnapshot().status.type === 'recoverable') fill(draft.restore());
 * input.addEventListener('input', () => draft.update(readForm()));
 * form.addEventListener('submit', async () => {
 *   const revision = await draft.flush();
 *   await send(readForm());
 *   await draft.clear(revision ?? undefined);
 * });
 */
export function createDraft<T>(options: DraftOptions): DraftController<T> {
  const formId = options.formId;
  const profile = options.profile ?? 'default';
  const schemaVersion = options.schemaVersion ?? 1;
  const debounceMs = options.debounceMs ?? 400;
  const dbName = options.dbName ?? DEFAULT_DB;
  const tabId = options.tabId ?? randomId();
  const now = options.now ?? Date.now;

  let storage: DraftStorage;
  let opening: Promise<void>;
  let release = () => {};
  if (options.storage) {
    storage = options.storage;
    opening = storage.open();
  } else {
    const acquired = acquireDefaultStorage(dbName);
    storage = acquired.storage;
    opening = acquired.opening;
    release = acquired.release;
  }

  let snapshot: DraftSnapshot<T> = {
    status: { type: 'loading' },
    revision: 0,
    dirty: false,
    saving: false,
    lastSavedAt: null,
    notice: null,
    persistent: storage.persistent,
  };

  const listeners = new Set<() => void>();
  let destroyed = false;
  /** Values not yet written. `undefined` when everything is saved. */
  let pending: { values: T } | undefined;
  /** Latest values known to be on screen. */
  let current: { values: T } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Serialises storage writes from this tab. */
  let queue: Promise<unknown> = Promise.resolve();

  const set = (patch: Partial<DraftSnapshot<T>>) => {
    if (destroyed) return;
    snapshot = { ...snapshot, ...patch };
    for (const listener of [...listeners]) listener();
  };
  const setStatus = (status: DraftStatus<T>) => set({ status });
  const notify = (notice: DraftNotice | null) => set({ notice });

  const enqueue = <R>(task: () => Promise<R>): Promise<R> => {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  };

  const cancelTimer = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };

  // ---------------------------------------------------------------- channel
  const channelName =
    options.channel === false
      ? null
      : typeof options.channel === 'string'
        ? options.channel
        : `draft-rescue:${dbName}`;
  const channel =
    channelName && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(channelName) : null;

  const broadcast = (type: DraftBroadcast['type'], revision: number) => {
    if (!channel || destroyed) return;
    const message: DraftBroadcast = { source: 'draft-rescue', type, formId, profile, revision, tabId };
    try {
      channel.postMessage(message);
    } catch {
      // A closed channel must never break saving.
    }
  };

  // ------------------------------------------------------------ migrations
  /** Bring a stored record to the current schema, or throw. */
  const upgrade = async (record: DraftRecord<unknown>): Promise<DraftRecord<T>> => {
    if (record.schemaVersion === schemaVersion) return record as DraftRecord<T>;
    if (record.schemaVersion > schemaVersion) {
      throw new Error(
        `Draft was saved by a newer version of this form (schema ${record.schemaVersion}, this page understands ${schemaVersion}).`,
      );
    }
    if (!options.migrate) {
      throw new Error(
        `Draft uses schema ${record.schemaVersion} but the form is at ${schemaVersion} and no migrate() was provided.`,
      );
    }
    const values = (await options.migrate(structuredClone(record.values), record.schemaVersion)) as T;
    return { ...record, values, schemaVersion };
  };

  const schemaNotice = (record: DraftRecord<unknown>, error: unknown): DraftNotice => ({
    kind: 'schema-mismatch',
    message: `A saved draft from ${new Date(record.updatedAt).toLocaleString()} could not be restored: ${errorMessage(error)}`,
    error,
    record,
  });

  /** Read the stored record for this form, migrated. `null` when absent or unreadable. */
  const readStored = async (): Promise<DraftRecord<T> | null> => {
    const record = await storage.get<unknown>(formId, profile);
    if (!record) return null;
    try {
      return await upgrade(record);
    } catch (error) {
      notify(schemaNotice(record, error));
      return null;
    }
  };

  // ----------------------------------------------------------------- writes
  const scheduleWrite = () => {
    cancelTimer();
    if (destroyed || snapshot.status.type !== 'ready' || !pending) return;
    timer = setTimeout(() => {
      timer = undefined;
      void write();
    }, debounceMs);
  };

  const write = (): Promise<number | null> =>
    enqueue(async () => {
      if (destroyed || snapshot.status.type !== 'ready') return null;
      if (!pending) return snapshot.revision || null;
      const attempt = pending;
      set({ saving: true });
      try {
        const result = await storage.put<T>(
          { formId, profile, schemaVersion, updatedAt: now(), tabId, values: attempt.values },
          snapshot.revision,
        );
        if (result.ok) {
          const stillPending = pending !== attempt;
          if (!stillPending) pending = undefined;
          set({
            saving: false,
            revision: result.record.revision,
            lastSavedAt: result.record.updatedAt,
            dirty: stillPending,
            notice: snapshot.notice?.kind === 'write-failed' ? null : snapshot.notice,
          });
          broadcast('saved', result.record.revision);
          if (stillPending) scheduleWrite();
          return result.record.revision;
        }
        // Someone else wrote first: stop and let the user decide.
        set({ saving: false });
        await enterConflict(result.current);
        return null;
      } catch (error) {
        set({
          saving: false,
          notice: {
            kind: 'write-failed',
            message: `Your changes could not be saved locally (${errorMessage(error)}). They are kept in this tab and saving will be retried.`,
            error,
          },
        });
        return null;
      }
    });

  const enterConflict = async (remoteRaw: DraftRecord<unknown>) => {
    cancelTimer();
    let remote: DraftRecord<T>;
    try {
      remote = await upgrade(remoteRaw);
    } catch (error) {
      notify(schemaNotice(remoteRaw, error));
      // The other tab runs a schema we cannot read; we must not overwrite it.
      // Keep the local edits pending and wait for the user to reload.
      return;
    }
    const local = pending ?? current;
    if (local) {
      setStatus({ type: 'conflict', local: local.values, remote });
    } else {
      setStatus({ type: 'remote-newer', remote });
    }
  };

  // -------------------------------------------------------- remote changes
  const onRemote = async (message: DraftBroadcast) => {
    if (destroyed || message.source !== 'draft-rescue' || message.tabId === tabId) return;
    if (message.formId !== formId || message.profile !== profile) return;
    const status = snapshot.status;
    if (status.type === 'loading') return;

    if (message.type === 'cleared') {
      if (status.type === 'recoverable' && status.draft.revision === message.revision) {
        setStatus({ type: 'ready' });
      } else if (status.type === 'remote-newer' && status.remote.revision === message.revision) {
        setStatus({ type: 'ready' });
        notify({ kind: 'cleared-elsewhere', message: 'This form was submitted from another tab.' });
      } else if (status.type === 'ready' && message.revision >= snapshot.revision) {
        notify({ kind: 'cleared-elsewhere', message: 'This form was submitted from another tab.' });
      }
      return;
    }

    if (message.revision <= snapshot.revision) return;
    await enqueue(async () => {
      const latest = await readStored();
      if (!latest || latest.revision <= snapshot.revision) return;
      const now = snapshot.status;
      if (now.type === 'recoverable') {
        setStatus({ type: 'recoverable', draft: latest });
      } else if (now.type === 'conflict') {
        setStatus({ type: 'conflict', local: now.local, remote: latest });
      } else if (now.type === 'remote-newer') {
        setStatus({ type: 'remote-newer', remote: latest });
      } else if (now.type === 'ready') {
        cancelTimer();
        if (pending) {
          setStatus({ type: 'conflict', local: pending.values, remote: latest });
        } else {
          setStatus({ type: 'remote-newer', remote: latest });
        }
      }
    });
  };

  const onMessage = (event: MessageEvent) => {
    void onRemote(event.data as DraftBroadcast);
  };
  channel?.addEventListener('message', onMessage);

  // ------------------------------------------------------------------ load
  const ready = (async () => {
    try {
      await opening;
    } catch (error) {
      release();
      release = () => {};
      storage = createMemoryStorage();
      set({
        persistent: false,
        notice: {
          kind: 'storage-unavailable',
          message: `Drafts cannot be saved on this device (${errorMessage(error)}). Your changes are kept in this tab only.`,
          error,
        },
      });
    }
    if (destroyed) return;
    let record: DraftRecord<unknown> | undefined;
    try {
      record = await storage.get<unknown>(formId, profile);
    } catch (error) {
      notify({
        kind: 'storage-unavailable',
        message: `Saved drafts could not be read (${errorMessage(error)}).`,
        error,
      });
    }
    if (!record) {
      setStatus({ type: 'ready' });
      scheduleWrite();
      return;
    }
    try {
      const draft = await upgrade(record);
      setStatus({ type: 'recoverable', draft });
    } catch (error) {
      // Unreadable draft: tell the user, keep the raw record in the notice and
      // continue from its revision so the next save replaces it.
      set({ revision: record.revision, notice: schemaNotice(record, error) });
      setStatus({ type: 'ready' });
      scheduleWrite();
    }
  })();

  // ------------------------------------------------------------- public API
  const controller: DraftController<T> = {
    formId,
    profile,
    tabId,
    ready,

    getSnapshot: () => snapshot,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    update(values) {
      if (destroyed) return;
      current = { values };
      pending = { values };
      const status = snapshot.status;
      if (status.type === 'remote-newer') {
        setStatus({ type: 'conflict', local: values, remote: status.remote });
      } else if (status.type === 'conflict') {
        setStatus({ type: 'conflict', local: values, remote: status.remote });
      }
      set({ dirty: true });
      scheduleWrite();
    },

    flush() {
      cancelTimer();
      return write();
    },

    restore() {
      const status = snapshot.status;
      if (status.type !== 'recoverable') {
        throw new Error(`draft-rescue: restore() called while status is "${status.type}"`);
      }
      pending = undefined;
      current = { values: status.draft.values };
      set({ revision: status.draft.revision, dirty: false, status: { type: 'ready' } });
      return status.draft.values;
    },

    discard() {
      const status = snapshot.status;
      if (status.type !== 'recoverable') {
        return Promise.reject(
          new Error(`draft-rescue: discard() called while status is "${status.type}"`),
        );
      }
      return enqueue(async () => {
        const draft = status.draft;
        let deleted = false;
        try {
          deleted = await storage.delete(formId, profile, draft.revision);
        } catch (error) {
          notify({ kind: 'write-failed', message: `The draft could not be deleted (${errorMessage(error)}).`, error });
        }
        set({ revision: draft.revision });
        if (deleted) broadcast('cleared', draft.revision);
        if (!deleted) {
          // A newer revision arrived meanwhile: show it instead of losing it.
          const latest = await readStored();
          if (latest && latest.revision > draft.revision) {
            setStatus({ type: 'recoverable', draft: latest });
            return;
          }
        }
        setStatus({ type: 'ready' });
        scheduleWrite();
      });
    },

    async resolve(choice) {
      const status = snapshot.status;
      if (status.type !== 'conflict' && status.type !== 'remote-newer') {
        throw new Error(`draft-rescue: resolve() called while status is "${status.type}"`);
      }
      const remote = status.remote;
      const local = status.type === 'conflict' ? { values: status.local } : current;
      if (choice === 'theirs') {
        pending = undefined;
        current = { values: remote.values };
        cancelTimer();
        set({ revision: remote.revision, dirty: false, status: { type: 'ready' } });
        return { values: remote.values, discarded: (local?.values ?? remote.values) as T };
      }
      if (!local) {
        throw new Error('draft-rescue: resolve("mine") needs local values; call update() first.');
      }
      pending = { values: local.values };
      current = { values: local.values };
      set({ revision: remote.revision, dirty: true, status: { type: 'ready' } });
      await controller.flush();
      return { values: local.values, discarded: remote.values };
    },

    clear(revision) {
      cancelTimer();
      return enqueue(async () => {
        const target = revision ?? snapshot.revision;
        pending = undefined;
        set({ dirty: false });
        if (snapshot.status.type !== 'ready' && snapshot.status.type !== 'loading') {
          setStatus({ type: 'ready' });
        }
        if (!target) return false;
        let deleted = false;
        try {
          deleted = await storage.delete(formId, profile, target);
        } catch (error) {
          notify({ kind: 'write-failed', message: `The draft could not be cleared (${errorMessage(error)}).`, error });
          return false;
        }
        if (deleted) broadcast('cleared', target);
        return deleted;
      });
    },

    dismissNotice() {
      notify(null);
    },

    destroy() {
      if (destroyed) return;
      cancelTimer();
      channel?.removeEventListener('message', onMessage);
      channel?.close();
      destroyed = true;
      listeners.clear();
      release();
    },
  };

  return controller;
}
