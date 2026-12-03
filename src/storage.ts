import Dexie, { type Table } from 'dexie';
import type { DraftRecord, DraftStorage, PutResult } from './types';

const nextRevision = (expected: number, stored: DraftRecord<unknown> | undefined) =>
  Math.max(expected, stored?.revision ?? 0) + 1;

class DraftDatabase extends Dexie {
  drafts!: Table<DraftRecord<unknown>, [string, string]>;

  constructor(name: string) {
    super(name);
    // v1 schema: compound primary key [formId+profile], secondary index on profile.
    this.version(1).stores({ drafts: '[formId+profile], profile, updatedAt' });
  }
}

export interface IndexedDBStorageOptions {
  /** Database name. Defaults to `"draft-rescue"`. */
  dbName?: string;
}

/**
 * IndexedDB backend built on Dexie. Every write runs in a read-write
 * transaction so the compare-and-swap check is atomic across tabs.
 */
export function createIndexedDBStorage(options: IndexedDBStorageOptions = {}): DraftStorage {
  const dbName = options.dbName ?? 'draft-rescue';
  let db: DraftDatabase | null = null;

  const table = () => {
    if (!db) throw new Error('draft-rescue: storage used before open()');
    return db.drafts;
  };

  return {
    kind: 'indexeddb',
    persistent: true,

    async open() {
      if (typeof indexedDB === 'undefined') {
        throw new Error('IndexedDB is not available in this environment');
      }
      db = new DraftDatabase(dbName);
      await db.open();
    },

    async get<T>(formId: string, profile: string) {
      return (await table().get([formId, profile])) as DraftRecord<T> | undefined;
    },

    async put<T>(record: Omit<DraftRecord<T>, 'revision'>, expectedRevision: number) {
      const drafts = table();
      return db!.transaction('rw', drafts, async (): Promise<PutResult<T>> => {
        const stored = (await drafts.get([record.formId, record.profile])) as DraftRecord<T> | undefined;
        if (stored && stored.revision !== expectedRevision) {
          return { ok: false, current: stored };
        }
        const next: DraftRecord<T> = { ...record, revision: nextRevision(expectedRevision, stored) };
        await drafts.put(next as DraftRecord<unknown>);
        return { ok: true, record: next };
      });
    },

    async delete(formId: string, profile: string, revision: number) {
      const drafts = table();
      return db!.transaction('rw', drafts, async () => {
        const stored = await drafts.get([formId, profile]);
        if (!stored || stored.revision !== revision) return false;
        await drafts.delete([formId, profile]);
        return true;
      });
    },

    async list(profile: string) {
      return table().where('profile').equals(profile).sortBy('updatedAt');
    },

    close() {
      db?.close();
      db = null;
    },
  };
}

/**
 * Non-persistent backend. Shared maps can be passed to simulate several tabs
 * in tests. Also used automatically when IndexedDB cannot be opened.
 */
export function createMemoryStorage(
  map: Map<string, DraftRecord<unknown>> = new Map(),
): DraftStorage {
  const key = (formId: string, profile: string) => JSON.stringify([formId, profile]);
  const clone = <V>(value: V): V => structuredClone(value);

  return {
    kind: 'memory',
    persistent: false,
    async open() {},
    async get<T>(formId: string, profile: string) {
      const found = map.get(key(formId, profile));
      return found ? (clone(found) as DraftRecord<T>) : undefined;
    },
    async put<T>(record: Omit<DraftRecord<T>, 'revision'>, expectedRevision: number) {
      const k = key(record.formId, record.profile);
      const stored = map.get(k) as DraftRecord<T> | undefined;
      if (stored && stored.revision !== expectedRevision) {
        return { ok: false, current: clone(stored) } as PutResult<T>;
      }
      const next: DraftRecord<T> = clone({ ...record, revision: nextRevision(expectedRevision, stored) });
      map.set(k, next as DraftRecord<unknown>);
      return { ok: true, record: clone(next) } as PutResult<T>;
    },
    async delete(formId: string, profile: string, revision: number) {
      const k = key(formId, profile);
      const stored = map.get(k);
      if (!stored || stored.revision !== revision) return false;
      map.delete(k);
      return true;
    },
    async list(profile: string) {
      return [...map.values()]
        .filter((r) => r.profile === profile)
        .sort((a, b) => a.updatedAt - b.updatedAt)
        .map(clone);
    },
    close() {},
  };
}
