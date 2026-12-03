import { createDraft } from '../src';
import type { DraftOptions } from '../src';

let counter = 0;
/** A fresh database name per test keeps tests independent. */
export const freshDb = () => `draft-rescue-test-${Date.now()}-${counter++}`;

export async function waitFor(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('waitFor: condition not met in time');
    await new Promise((r) => setTimeout(r, 5));
  }
}

export interface Form {
  name: string;
  message: string;
}

/** Open a "tab": a controller with its own tab id sharing the database. */
export async function openTab(dbName: string, extra: Partial<DraftOptions> = {}) {
  const tab = createDraft<Form>({ formId: 'contact', dbName, debounceMs: 10, ...extra });
  await tab.ready;
  return tab;
}
