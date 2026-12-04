// Runnable quickstart. In a browser IndexedDB and BroadcastChannel are built in;
// in Node we load an IndexedDB polyfill so the same code runs from the terminal.
//
//   npm run build && node examples/quickstart.mjs
import 'fake-indexeddb/auto';
import { createDraft } from '../dist/index.js';

const options = { formId: 'contact', profile: 'user-42', debounceMs: 50 };

// 1. A user types into a form. Values are saved after 50 ms of inactivity.
const tabA = createDraft(options);
await tabA.ready;
tabA.update({ email: 'ada@example.com', message: 'Hello' });
await new Promise((r) => setTimeout(r, 100));
console.log('saved revision:', tabA.getSnapshot().revision);
tabA.destroy(); // the page is closed or refreshed

// 2. The form is opened again: the draft is offered for recovery.
const reopened = createDraft(options);
await reopened.ready;
const { status } = reopened.getSnapshot();
console.log('status after reload:', status.type, status.draft.values);
const values = reopened.restore();

// 3. A second tab edits the same draft while this tab has unsaved changes.
const tabB = createDraft(options);
await tabB.ready;
tabB.restore();
tabB.update({ ...values, message: 'Hello from tab B' });
await tabB.flush();

reopened.update({ ...values, message: 'Hello from tab A' });
await reopened.flush(); // refused: the stored revision moved on
const conflict = reopened.getSnapshot().status;
console.log('conflict:', conflict.type, '| mine:', conflict.local.message, '| theirs:', conflict.remote.values.message);

// 4. The user picks a version explicitly. Nothing was overwritten until now.
const { discarded } = await reopened.resolve('mine');
console.log('kept mine, discarded:', discarded.message, '| revision:', reopened.getSnapshot().revision);

// 5. Submit, then clear exactly the revision that was submitted.
const submitted = await reopened.flush();
console.log('cleared after submit:', await reopened.clear(submitted));

reopened.destroy();
tabB.destroy();
