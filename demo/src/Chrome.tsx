import Dexie from 'dexie';
import { useEffect, useState, type ReactNode } from 'react';
import { Check, Lock, RotateCw } from 'lucide-react';
import type { DraftBroadcast, DraftRecord } from 'draft-rescue';
import { time } from './lib';

/** A small fake browser window, so the demo can show "tabs" side by side. */
export function BrowserFrame({
  label,
  url = 'shop.example/support',
  onReload,
  children,
  accent,
  testId,
}: {
  label: string;
  url?: string;
  onReload?: () => void;
  children: ReactNode;
  accent?: 'a' | 'b';
  testId?: string;
}) {
  return (
    <div className={`frame ${accent ? `frame-${accent}` : ''}`} data-testid={testId}>
      <div className="frame-bar">
        <span className="lights" aria-hidden>
          <i />
          <i />
          <i />
        </span>
        <span className="frame-tab">{label}</span>
      </div>
      <div className="frame-url">
        {onReload ? (
          <button type="button" className="reload" onClick={onReload} aria-label={`Reload ${label}`} data-testid="reload">
            <RotateCw size={14} aria-hidden />
          </button>
        ) : (
          <span className="reload ghosted" aria-hidden>
            <RotateCw size={14} />
          </span>
        )}
        <span className="url">
          <span className="lock" aria-hidden>
            <Lock size={11} strokeWidth={2.5} />
          </span>
          {url}
        </span>
      </div>
      <div className="frame-body">{children}</div>
    </div>
  );
}

class InspectorDb extends Dexie {
  drafts!: Dexie.Table<DraftRecord<Record<string, string>>, [string, string]>;
  constructor(name: string) {
    super(name);
    this.version(1).stores({ drafts: '[formId+profile], profile, updatedAt' });
  }
}

/**
 * Live view of what Draft Rescue keeps in IndexedDB and of the messages it
 * sends between tabs. Developers like to see the machinery.
 */
export function Inspector({ dbName, title = 'IndexedDB · drafts' }: { dbName: string; title?: string }) {
  const [rows, setRows] = useState<DraftRecord<Record<string, string>>[]>([]);
  const [log, setLog] = useState<string[]>([]);

  useEffect(() => {
    const db = new InspectorDb(dbName);
    let alive = true;
    const refresh = () =>
      db.drafts
        .toArray()
        .then((r) => alive && setRows(r.sort((a, b) => a.formId.localeCompare(b.formId) || a.profile.localeCompare(b.profile))))
        .catch(() => alive && setRows([]));
    void refresh();
    const id = setInterval(refresh, 700);
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(`draft-rescue:${dbName}`) : null;
    if (channel) {
      channel.onmessage = (event: MessageEvent<DraftBroadcast>) => {
        const m = event.data;
        if (m?.source !== 'draft-rescue') return;
        setLog((l) => [`${time(Date.now())}  ${m.type.padEnd(7)} ${m.formId} · ${m.profile} · rev ${m.revision} · tab ${m.tabId.slice(0, 4)}`, ...l].slice(0, 30));
        void refresh();
      };
    }
    return () => {
      alive = false;
      clearInterval(id);
      channel?.close();
      db.close();
    };
  }, [dbName]);

  return (
    <aside className="inspector" aria-label="Storage inspector" data-testid={`inspector-${dbName}`}>
      <div className="inspector-head">
        <span className="pulse" aria-hidden />
        {title}
        <span className="count">{rows.length} record{rows.length === 1 ? '' : 's'}</span>
      </div>
      {rows.length === 0 ? (
        <p className="inspector-empty">Empty. Start typing and a record appears here.</p>
      ) : (
        <div className="records">
          {rows.map((r) => (
            <div className="record" key={`${r.formId}:${r.profile}`} data-testid="record" data-form={r.formId} data-profile={r.profile}>
              <div className="record-key">
                <b>{r.formId}</b> <span>· {r.profile}</span>
              </div>
              <div className="record-meta">
                <span className="tag">rev {r.revision}</span>
                <span className="tag">schema v{r.schemaVersion}</span>
                <span className="tag">tab {r.tabId.slice(0, 4)}</span>
                <span className="tag">{time(r.updatedAt)}</span>
              </div>
              <code className="record-values">{JSON.stringify(r.values)}</code>
            </div>
          ))}
        </div>
      )}
      <div className="inspector-head small">BroadcastChannel</div>
      <pre className="channel-log">{log.length ? log.join('\n') : 'No messages yet.'}</pre>
    </aside>
  );
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="copy"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          /* clipboard blocked: nothing to do */
        }
      }}
    >
      {done ? (
        <>
          Copied <Check size={14} aria-hidden />
        </>
      ) : (
        label
      )}
    </button>
  );
}
