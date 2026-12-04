import { createIndexedDBStorage, type DraftStorage, type Migrate } from 'draft-rescue';

export type Values = Record<string, string>;

export interface Field {
  name: string;
  label: string;
  kind?: 'text' | 'textarea' | 'select';
  options?: string[];
  placeholder?: string;
}

export interface FormSpec {
  formId: string;
  title: string;
  schemaVersion: number;
  migrate?: Migrate;
  fields: Field[];
  submitLabel?: string;
}

export const emptyValues = (spec: FormSpec): Values =>
  Object.fromEntries(spec.fields.map((f) => [f.name, f.kind === 'select' ? (f.options?.[0] ?? '') : '']));

export const time = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export const ago = (ms: number) => {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min ago` : time(ms);
};

// ------------------------------------------------------------------ forms

export const ticketForm: FormSpec = {
  formId: 'support-ticket',
  title: 'New support ticket',
  schemaVersion: 1,
  submitLabel: 'Send ticket',
  fields: [
    { name: 'subject', label: 'Subject', placeholder: 'Invoice shows the wrong VAT rate' },
    { name: 'category', label: 'Category', kind: 'select', options: ['Billing', 'Bug report', 'Feature idea', 'Other'] },
    { name: 'message', label: 'Message', kind: 'textarea', placeholder: 'Tell us what happened…' },
  ],
};

export const shippingForm: FormSpec = {
  formId: 'shipping-address',
  title: 'Shipping address',
  schemaVersion: 1,
  submitLabel: 'Save address',
  fields: [
    { name: 'fullName', label: 'Full name', placeholder: 'Ada Lovelace' },
    { name: 'street', label: 'Street', placeholder: '12 Analytical Row' },
    { name: 'city', label: 'City', placeholder: 'London' },
  ],
};

export const noteForm: FormSpec = {
  formId: 'cover-letter',
  title: 'Cover letter',
  schemaVersion: 1,
  submitLabel: 'Apply',
  fields: [
    { name: 'role', label: 'Role', placeholder: 'Senior frontend engineer' },
    { name: 'letter', label: 'Letter', kind: 'textarea', placeholder: 'Dear hiring team, …' },
  ],
};

/** Three releases of the same form, used by the migrations section. */
export const releases: Record<'v1' | 'v2' | 'v3', FormSpec & { note: string }> = {
  v1: {
    formId: 'feedback',
    title: 'Feedback (release 1)',
    schemaVersion: 1,
    note: 'Fields: subject, body.',
    fields: [
      { name: 'subject', label: 'Subject', placeholder: 'Loving the new editor' },
      { name: 'body', label: 'Body', kind: 'textarea', placeholder: 'Write a few words…' },
    ],
  },
  v2: {
    formId: 'feedback',
    title: 'Feedback (release 2)',
    schemaVersion: 2,
    note: '"body" became "message", and a mood picker was added. Ships a migrate().',
    migrate: (values, from) => {
      if (from === 1) {
        const v = values as { subject?: string; body?: string };
        return { subject: v.subject ?? '', mood: '🙂 Happy', message: v.body ?? '' };
      }
      throw new Error(`no migration from schema ${from}`);
    },
    fields: [
      { name: 'subject', label: 'Subject' },
      { name: 'mood', label: 'Mood', kind: 'select', options: ['🙂 Happy', '😐 Meh', '😠 Annoyed'] },
      { name: 'message', label: 'Message', kind: 'textarea' },
    ],
  },
  v3: {
    formId: 'feedback',
    title: 'Feedback (release 3)',
    schemaVersion: 3,
    note: 'Someone forgot the migration. Older drafts cannot be read.',
    fields: [
      { name: 'subject', label: 'Subject' },
      { name: 'rating', label: 'Rating', kind: 'select', options: ['★★★★★', '★★★★', '★★★', '★★', '★'] },
      { name: 'message', label: 'Message', kind: 'textarea' },
    ],
  },
};

// --------------------------------------------------------- failure storage

export interface Faults {
  blocked: boolean;
  diskFull: boolean;
}

/**
 * IndexedDB storage with switchable faults: refuse to open (private mode,
 * blocked site data) or refuse writes (QuotaExceededError).
 */
export function createFaultyStorage(dbName: string, faults: { current: Faults }): DraftStorage {
  const real = createIndexedDBStorage({ dbName });
  return {
    ...real,
    kind: 'faulty-indexeddb',
    open: () =>
      faults.current.blocked
        ? Promise.reject(new DOMException('The user denied permission to access the database.', 'SecurityError'))
        : real.open(),
    put: (record, expected) =>
      faults.current.diskFull
        ? Promise.reject(new DOMException('The quota has been exceeded.', 'QuotaExceededError'))
        : real.put(record, expected),
  };
}

export const REPO = 'https://github.com/afshinhaghighat/draft-rescue';
export const NPM = 'https://www.npmjs.com/package/draft-rescue';
