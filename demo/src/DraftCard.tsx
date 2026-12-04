import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { DraftNoticeKind, DraftStorage } from 'draft-rescue';
import { useDraftRescue, type UseDraftRescueResult } from 'draft-rescue/react';
import { ago, emptyValues, time, type FormSpec, type Values } from './lib';

interface Props {
  spec: FormSpec;
  dbName: string;
  profile?: string;
  storage?: DraftStorage;
  debounceMs?: number;
  testId: string;
  /** Called after a successful (simulated) submit. */
  onSubmitted?: (revision: number | null, cleared: boolean) => void;
}

export function DraftCard({ spec, dbName, profile, storage, debounceMs = 450, testId, onSubmitted }: Props) {
  const draft = useDraftRescue<Values>({
    formId: spec.formId,
    profile,
    dbName,
    schemaVersion: spec.schemaVersion,
    migrate: spec.migrate,
    storage,
    debounceMs,
  });
  const [values, setValues] = useState<Values>(() => emptyValues(spec));
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<string | null>(null);

  const change = (name: string, value: string) => {
    const next = { ...values, [name]: value };
    setValues(next);
    setSent(null);
    draft.save(next);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSending(true);
    const revision = await draft.flush();
    await new Promise((r) => setTimeout(r, 650)); // pretend to call the API
    const cleared = await draft.clear(revision ?? undefined);
    setValues(emptyValues(spec));
    setSending(false);
    setSent(cleared ? `Sent! Draft revision ${revision} was cleared.` : 'Sent! There was no saved draft to clear.');
    onSubmitted?.(revision, cleared);
  };

  const fill = (v: Values) => setValues({ ...emptyValues(spec), ...v });
  const status = draft.status;
  const locked = status.type === 'loading' || status.type === 'recoverable';
  const differing =
    status.type === 'conflict'
      ? new Set(spec.fields.filter((f) => (status.local[f.name] ?? '') !== (status.remote.values[f.name] ?? '')).map((f) => f.name))
      : new Set<string>();

  return (
    <div className="draft-card" data-testid={testId}>
      <div className="draft-card-head">
        <h4>{spec.title}</h4>
        <SaveChip draft={draft} />
      </div>

      {draft.notice && <NoticeBanner draft={draft} />}

      {status.type === 'recoverable' && (
        <Banner tone="rescue" testId="recover-banner" icon={<LifebuoyIcon />} title="We kept your unfinished draft">
          <p>
            Saved {ago(status.draft.updatedAt)} · revision {status.draft.revision} · schema v{status.draft.schemaVersion}
          </p>
          <Preview values={status.draft.values} spec={spec} />
          <div className="actions">
            <button type="button" className="btn primary" data-testid="restore" onClick={() => fill(draft.restore())}>
              Restore draft
            </button>
            <button type="button" className="btn quiet" data-testid="discard" onClick={() => void draft.discard()}>
              Start fresh
            </button>
          </div>
        </Banner>
      )}

      {status.type === 'remote-newer' && (
        <Banner tone="info" testId="remote-banner" icon={<TabsIcon />} title="Updated in another tab">
          <p>
            Revision {status.remote.revision} was saved elsewhere at {time(status.remote.updatedAt)}. Nothing here was
            touched.
          </p>
          <div className="actions">
            <button type="button" className="btn primary" data-testid="use-theirs" onClick={async () => fill((await draft.resolve('theirs')).values)}>
              Load the newer draft
            </button>
            <button
              type="button"
              className="btn quiet"
              data-testid="keep-mine"
              onClick={() => {
                draft.save(values);
                void draft.resolve('mine');
              }}
            >
              Keep this tab's
            </button>
          </div>
        </Banner>
      )}

      {status.type === 'conflict' && (
        <Banner tone="conflict" testId="conflict-banner" icon={<SplitIcon />} title="Two versions, your call">
          <p>This tab and another tab both changed the draft. Nothing is overwritten until you pick one.</p>
          <div className="compare">
            <Version label="This tab" values={status.local} spec={spec} differing={differing} testId="mine-version" />
            <Version label={`Other tab · ${time(status.remote.updatedAt)}`} values={status.remote.values} spec={spec} differing={differing} testId="theirs-version" />
          </div>
          <div className="actions">
            <button type="button" className="btn primary" data-testid="keep-mine" onClick={async () => fill((await draft.resolve('mine')).values)}>
              Keep this tab's
            </button>
            <button type="button" className="btn quiet" data-testid="use-theirs" onClick={async () => fill((await draft.resolve('theirs')).values)}>
              Use the other tab's
            </button>
          </div>
        </Banner>
      )}

      <form onSubmit={submit} className="fields" aria-busy={sending}>
        <fieldset disabled={locked || sending}>
          {spec.fields.map((field) => (
            <label key={field.name} className="field">
              <span>{field.label}</span>
              {field.kind === 'textarea' ? (
                <textarea name={field.name} rows={3} placeholder={field.placeholder} value={values[field.name] ?? ''} onChange={(e) => change(field.name, e.target.value)} />
              ) : field.kind === 'select' ? (
                <select name={field.name} value={values[field.name] ?? ''} onChange={(e) => change(field.name, e.target.value)}>
                  {field.options?.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              ) : (
                <input name={field.name} placeholder={field.placeholder} value={values[field.name] ?? ''} onChange={(e) => change(field.name, e.target.value)} autoComplete="off" />
              )}
            </label>
          ))}
          <div className="form-foot">
            <button type="submit" className="btn ink" data-testid="submit" disabled={status.type === 'conflict'}>
              {sending ? 'Sending…' : (spec.submitLabel ?? 'Submit')}
            </button>
            {sent && (
              <span className="sent" data-testid="submitted" role="status">
                {sent}
              </span>
            )}
          </div>
        </fieldset>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------- pieces

function SaveChip({ draft }: { draft: UseDraftRescueResult<Values> }) {
  // Re-render every few seconds so "saved 12s ago" stays honest.
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 5000);
    return () => clearInterval(id);
  }, []);

  let text: string;
  let tone = 'idle';
  if (draft.status.type === 'loading') text = 'Opening…';
  else if (draft.status.type === 'recoverable') {
    text = `Draft found · rev ${draft.status.draft.revision}`;
    tone = 'busy';
  } else if (draft.saving) {
    text = 'Saving…';
    tone = 'busy';
  } else if (draft.dirty) {
    text = 'Unsaved';
    tone = 'busy';
  } else if (draft.lastSavedAt) {
    text = `Saved · rev ${draft.revision} · ${ago(draft.lastSavedAt)}`;
    tone = 'ok';
  } else text = draft.revision ? `rev ${draft.revision}` : 'No draft yet';
  if (!draft.persistent) tone = 'warn';

  return (
    <span className={`chip chip-${tone}`} data-testid="save-state" data-revision={draft.revision} title={draft.persistent ? 'Stored in IndexedDB' : 'Memory only'}>
      <span className="dot" aria-hidden />
      {draft.persistent ? text : `Memory only · ${text}`}
    </span>
  );
}

const noticeCopy: Record<DraftNoticeKind, string> = {
  'storage-unavailable': 'Drafts are not being saved on this device',
  'write-failed': 'Your latest changes could not be saved',
  'schema-mismatch': 'An old draft could not be restored',
  'cleared-elsewhere': 'Submitted from another tab',
};

function NoticeBanner({ draft }: { draft: UseDraftRescueResult<Values> }) {
  const notice = draft.notice!;
  const tone = notice.kind === 'cleared-elsewhere' ? 'info' : 'warn';
  const download = () => {
    const blob = new Blob([JSON.stringify(notice.record, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `draft-${notice.record?.formId ?? 'backup'}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div className={`banner banner-${tone}`} data-testid="notice" data-kind={notice.kind} role="alert">
      <div className="banner-icon" aria-hidden>
        {tone === 'warn' ? '⚠︎' : 'ⓘ'}
      </div>
      <div className="banner-body">
        <strong>{noticeCopy[notice.kind]}</strong>
        <p>{notice.message}</p>
        {notice.record && (
          <details>
            <summary>See the unreadable draft</summary>
            <pre>{JSON.stringify(notice.record.values, null, 2)}</pre>
            <button type="button" className="btn quiet small" onClick={download}>
              Download a copy
            </button>
          </details>
        )}
      </div>
      <button type="button" className="icon-btn" aria-label="Dismiss" onClick={draft.dismissNotice}>
        ×
      </button>
    </div>
  );
}

function Banner({ tone, title, icon, children, testId }: { tone: string; title: string; icon: ReactNode; children: ReactNode; testId: string }) {
  return (
    <div className={`banner banner-${tone}`} data-testid={testId} role="status">
      <div className="banner-icon" aria-hidden>
        {icon}
      </div>
      <div className="banner-body">
        <strong>{title}</strong>
        {children}
      </div>
    </div>
  );
}

function Preview({ values, spec }: { values: Values; spec: FormSpec }) {
  const filled = spec.fields.filter((f) => values[f.name]);
  if (!filled.length) return null;
  return (
    <ul className="preview">
      {filled.map((f) => (
        <li key={f.name}>
          <span>{f.label}</span> {values[f.name]}
        </li>
      ))}
    </ul>
  );
}

function Version({ label, values, spec, differing, testId }: { label: string; values: Values; spec: FormSpec; differing: Set<string>; testId: string }) {
  return (
    <div className="version" data-testid={testId}>
      <h5>{label}</h5>
      <dl>
        {spec.fields.map((f) => (
          <div key={f.name} className={differing.has(f.name) ? 'diff' : ''}>
            <dt>{f.label}</dt>
            <dd>{values[f.name] || <em>empty</em>}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function LifebuoyIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.2" />
      <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="2.2" />
      <path d="M5.6 5.6l3.6 3.6M14.8 14.8l3.6 3.6M18.4 5.6l-3.6 3.6M9.2 14.8l-3.6 3.6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

function TabsIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="3" y="6" width="14" height="14" rx="2" stroke="currentColor" strokeWidth="2" />
      <path d="M7 3h12a2 2 0 012 2v12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function SplitIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M12 21v-7M12 14L5 6M12 14l7-8M5 6V10M5 6h4M19 6v4M19 6h-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
