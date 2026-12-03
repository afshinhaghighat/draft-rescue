import { afterEach, describe, expect, it } from 'vitest';
import { createDraft, createIndexedDBStorage, createMemoryStorage, type DraftController, type DraftStorage } from '../src';
import { freshDb, openTab, waitFor, type Form } from './helpers';

const open: DraftController<unknown>[] = [];
const track = <T,>(c: DraftController<T>) => {
  open.push(c as DraftController<unknown>);
  return c;
};
afterEach(() => {
  while (open.length) open.pop()!.destroy();
});

describe('persistence', () => {
  it('writes debounced, versioned snapshots and offers them after a reload', async () => {
    const dbName = freshDb();
    const tab = track(await openTab(dbName));
    expect(tab.getSnapshot().status.type).toBe('ready');

    tab.update({ name: 'A', message: '' });
    tab.update({ name: 'Ad', message: '' });
    tab.update({ name: 'Ada', message: 'hi' });
    expect(tab.getSnapshot().dirty).toBe(true);
    await waitFor(() => tab.getSnapshot().revision === 1);
    expect(tab.getSnapshot().dirty).toBe(false);
    tab.destroy();

    const reloaded = track(await openTab(dbName));
    const status = reloaded.getSnapshot().status;
    expect(status.type).toBe('recoverable');
    if (status.type !== 'recoverable') return;
    expect(status.draft).toMatchObject({
      formId: 'contact',
      profile: 'default',
      revision: 1,
      schemaVersion: 1,
      values: { name: 'Ada', message: 'hi' },
    });
    expect(typeof status.draft.updatedAt).toBe('number');
  });

  it('keeps drafts of different profiles apart', async () => {
    const dbName = freshDb();
    const alice = track(await openTab(dbName, { profile: 'alice' }));
    alice.update({ name: 'Alice', message: '' });
    await alice.flush();

    const bob = track(await openTab(dbName, { profile: 'bob' }));
    expect(bob.getSnapshot().status.type).toBe('ready');
  });

  it('restore() returns the values and continues from the stored revision', async () => {
    const dbName = freshDb();
    const first = track(await openTab(dbName));
    first.update({ name: 'Ada', message: '' });
    await first.flush();
    first.destroy();

    const second = track(await openTab(dbName));
    expect(second.restore()).toEqual({ name: 'Ada', message: '' });
    second.update({ name: 'Ada L', message: '' });
    expect(await second.flush()).toBe(2);
  });

  it('discard() deletes the stored draft', async () => {
    const dbName = freshDb();
    const first = track(await openTab(dbName));
    first.update({ name: 'Ada', message: '' });
    await first.flush();
    first.destroy();

    const second = track(await openTab(dbName));
    await second.discard();
    expect(second.getSnapshot().status.type).toBe('ready');
    second.destroy();

    const third = track(await openTab(dbName));
    expect(third.getSnapshot().status.type).toBe('ready');
  });

  it('holds edits made before restore/discard is chosen', async () => {
    const dbName = freshDb();
    const first = track(await openTab(dbName));
    first.update({ name: 'saved', message: '' });
    await first.flush();
    first.destroy();

    const second = track(await openTab(dbName));
    second.update({ name: 'typed', message: '' });
    expect(await second.flush()).toBeNull();
    const storage = createIndexedDBStorage({ dbName });
    await storage.open();
    expect((await storage.get<Form>('contact', 'default'))?.values.name).toBe('saved');
    storage.close();

    await second.discard();
    await waitFor(() => second.getSnapshot().revision === 2);
  });
});

describe('multiple tabs', () => {
  it('shows a conflict when both tabs edited, and never overwrites silently', async () => {
    const dbName = freshDb();
    const a = track(await openTab(dbName));
    const b = track(await openTab(dbName));

    a.update({ name: 'from A', message: '' });
    b.update({ name: 'from B', message: '' });
    expect(await a.flush()).toBe(1);

    await waitFor(() => b.getSnapshot().status.type === 'conflict');
    const status = b.getSnapshot().status;
    if (status.type !== 'conflict') throw new Error('expected conflict');
    expect(status.local).toEqual({ name: 'from B', message: '' });
    expect(status.remote.values).toEqual({ name: 'from A', message: '' });

    // Nothing is written while the conflict is open.
    expect(await b.flush()).toBeNull();

    const result = await b.resolve('mine');
    expect(result.values.name).toBe('from B');
    expect(result.discarded.name).toBe('from A');
    expect(b.getSnapshot().revision).toBe(2);

    // A had no unsaved edits, so it is told a newer revision exists.
    await waitFor(() => a.getSnapshot().status.type === 'remote-newer');
    const theirs = await a.resolve('theirs');
    expect(theirs.values.name).toBe('from B');
    expect(a.getSnapshot().revision).toBe(2);
  });

  it('detects conflicts through compare-and-swap even without BroadcastChannel', async () => {
    const dbName = freshDb();
    const a = track(await openTab(dbName, { channel: false }));
    const b = track(await openTab(dbName, { channel: false }));
    a.update({ name: 'A', message: '' });
    await a.flush();
    b.update({ name: 'B', message: '' });
    expect(await b.flush()).toBeNull();
    expect(b.getSnapshot().status.type).toBe('conflict');

    await b.resolve('theirs');
    expect(b.getSnapshot()).toMatchObject({ revision: 1, dirty: false });
  });

  it('turns a remote-newer notice into a conflict when the user keeps typing', async () => {
    const dbName = freshDb();
    const a = track(await openTab(dbName));
    const b = track(await openTab(dbName));
    a.update({ name: 'A', message: '' });
    await a.flush();
    await waitFor(() => b.getSnapshot().status.type === 'remote-newer');
    b.update({ name: 'B', message: '' });
    expect(b.getSnapshot().status.type).toBe('conflict');
  });

  it('refreshes the recoverable draft when another tab saves a newer one', async () => {
    const dbName = freshDb();
    const a = track(await openTab(dbName));
    a.update({ name: 'v1', message: '' });
    await a.flush();
    const b = track(await openTab(dbName));
    expect(b.getSnapshot().status.type).toBe('recoverable');
    a.update({ name: 'v2', message: '' });
    await a.flush();
    await waitFor(() => {
      const s = b.getSnapshot().status;
      return s.type === 'recoverable' && s.draft.revision === 2;
    });
  });
});

describe('clear on submit', () => {
  it('clears the submitted form and leaves another form intact', async () => {
    const dbName = freshDb();
    const contact = track(createDraft<Form>({ formId: 'contact', dbName, debounceMs: 10 }));
    const billing = track(createDraft<{ iban: string }>({ formId: 'billing', dbName, debounceMs: 10 }));
    await Promise.all([contact.ready, billing.ready]);

    contact.update({ name: 'Ada', message: 'hello' });
    billing.update({ iban: 'DE00' });
    const revision = await contact.flush();
    await billing.flush();

    expect(await contact.clear(revision ?? undefined)).toBe(true);

    const storage = createIndexedDBStorage({ dbName });
    await storage.open();
    expect(await storage.get('contact', 'default')).toBeUndefined();
    expect((await storage.get<{ iban: string }>('billing', 'default'))?.values).toEqual({ iban: 'DE00' });
    storage.close();
  });

  it('only clears the submitted revision, not a newer one from another tab', async () => {
    const dbName = freshDb();
    const a = track(await openTab(dbName));
    a.update({ name: 'submitted', message: '' });
    const submitted = await a.flush();

    const b = track(await openTab(dbName));
    b.restore();
    b.update({ name: 'newer', message: '' });
    await b.flush();

    expect(await a.clear(submitted ?? undefined)).toBe(false);
    const check = track(await openTab(dbName));
    const status = check.getSnapshot().status;
    expect(status.type === 'recoverable' && status.draft.values.name).toBe('newer');
  });

  it('cancels a pending debounced write so the draft is not recreated', async () => {
    const dbName = freshDb();
    const tab = track(await openTab(dbName, { debounceMs: 30 }));
    tab.update({ name: 'x', message: '' });
    const revision = await tab.flush();
    tab.update({ name: 'xy', message: '' });
    await tab.clear(revision ?? undefined);
    await new Promise((r) => setTimeout(r, 60));
    tab.destroy();
    const again = track(await openTab(dbName));
    expect(again.getSnapshot().status.type).toBe('ready');
  });

  it('tells other tabs that the form was submitted', async () => {
    const dbName = freshDb();
    const a = track(await openTab(dbName));
    const b = track(await openTab(dbName));
    a.update({ name: 'x', message: '' });
    await a.flush();
    await waitFor(() => b.getSnapshot().status.type === 'remote-newer');
    await a.clear();
    await waitFor(() => b.getSnapshot().notice?.kind === 'cleared-elsewhere');
    expect(b.getSnapshot().status.type).toBe('ready');
  });
});

describe('failures', () => {
  it('falls back to memory with a notice when storage cannot open', async () => {
    const broken: DraftStorage = {
      ...createMemoryStorage(),
      kind: 'broken',
      persistent: true,
      open: () => Promise.reject(new Error('SecurityError: blocked')),
    };
    const tab = track(createDraft<Form>({ formId: 'contact', storage: broken, debounceMs: 5 }));
    await tab.ready;
    const snap = tab.getSnapshot();
    expect(snap.notice?.kind).toBe('storage-unavailable');
    expect(snap.persistent).toBe(false);
    tab.update({ name: 'still works', message: '' });
    expect(await tab.flush()).toBe(1);
  });

  it('reports a failed write, keeps the values and retries', async () => {
    const memory = createMemoryStorage();
    let fail = true;
    const flaky: DraftStorage = {
      ...memory,
      put: (record, expected) =>
        fail ? Promise.reject(new DOMException('quota', 'QuotaExceededError')) : memory.put(record, expected),
    };
    const tab = track(createDraft<Form>({ formId: 'contact', storage: flaky, debounceMs: 5 }));
    await tab.ready;
    tab.update({ name: 'Ada', message: '' });
    expect(await tab.flush()).toBeNull();
    expect(tab.getSnapshot()).toMatchObject({ dirty: true, notice: { kind: 'write-failed' } });

    fail = false;
    expect(await tab.flush()).toBe(1);
    expect(tab.getSnapshot()).toMatchObject({ dirty: false, notice: null });
  });
});

describe('schema versions', () => {
  const seed = async (dbName: string, schemaVersion: number, values: unknown) => {
    const storage = createIndexedDBStorage({ dbName });
    await storage.open();
    await storage.put(
      { formId: 'contact', profile: 'default', schemaVersion, updatedAt: Date.now(), tabId: 'seed', values },
      0,
    );
    storage.close();
  };

  it('migrates older drafts', async () => {
    const dbName = freshDb();
    await seed(dbName, 1, { fullName: 'Ada Lovelace' });
    const tab = track(
      await openTab(dbName, {
        schemaVersion: 2,
        migrate: (values, from) => {
          expect(from).toBe(1);
          const v = values as { fullName: string };
          return { name: v.fullName, message: '' };
        },
      }),
    );
    const status = tab.getSnapshot().status;
    expect(status.type === 'recoverable' && status.draft).toMatchObject({
      schemaVersion: 2,
      values: { name: 'Ada Lovelace', message: '' },
    });
  });

  it('shows a recovery notice when a draft cannot be migrated', async () => {
    const dbName = freshDb();
    await seed(dbName, 1, { fullName: 'Ada' });
    const tab = track(await openTab(dbName, { schemaVersion: 2 }));
    const snap = tab.getSnapshot();
    expect(snap.status.type).toBe('ready');
    expect(snap.notice?.kind).toBe('schema-mismatch');
    expect(snap.notice?.record?.values).toEqual({ fullName: 'Ada' });
    // The next save replaces the unreadable draft instead of conflicting with it.
    tab.update({ name: 'new', message: '' });
    expect(await tab.flush()).toBe(2);
  });

  it('refuses drafts written by a newer schema', async () => {
    const dbName = freshDb();
    await seed(dbName, 3, { anything: true });
    const tab = track(await openTab(dbName, { schemaVersion: 2, migrate: (v) => v }));
    expect(tab.getSnapshot().notice?.kind).toBe('schema-mismatch');
  });
});
