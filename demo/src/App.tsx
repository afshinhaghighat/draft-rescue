import { useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowDown } from 'lucide-react';
import { BrowserFrame, CopyButton, Inspector } from './Chrome';
import { DraftCard, LifebuoyIcon } from './DraftCard';
import { createFaultyStorage, NPM, noteForm, releases, REPO, shippingForm, ticketForm, type Faults } from './lib';

const DB = {
  recovery: 'dr-demo-recovery',
  tabs: 'dr-demo-tabs',
  submit: 'dr-demo-submit',
  profiles: 'dr-demo-profiles',
  schema: 'dr-demo-schema',
  failures: 'dr-demo-failures',
} as const;

export function App() {
  return (
    <>
      <Header />
      <Hero />
      <main>
        <RecoverySection />
        <TabsSection />
        <SubmitSection />
        <SchemaSection />
        <FailuresSection />
        <ProfilesSection />
        <HowItWorks />
        <GetStarted />
      </main>
      <Footer />
    </>
  );
}

// ------------------------------------------------------------------ layout

function Header() {
  return (
    <header className="topbar">
      <a className="wordmark" href="#top">
        <span className="buoy">
          <LifebuoyIcon size={22} />
        </span>
        Draft Rescue
      </a>
      <nav>
        <a href="#recovery">Features</a>
        <a href="#how">How it works</a>
        <a href="#start">Get started</a>
        <a href={REPO} className="gh">
          GitHub
        </a>
      </nav>
    </header>
  );
}

const INSTALL = 'npm install draft-rescue';

function Hero() {
  return (
    <section className="hero" id="top">
      <div className="hero-copy">
        <p className="eyebrow">A tiny library for forms that people actually finish</p>
        <h1>
          Never lose a <em>half‑written</em> form again.
        </h1>
        <p className="lede">
          Draft Rescue saves form drafts to IndexedDB as people type, offers them back after a refresh or crash, and
          refuses to let two tabs overwrite each other. Migrations, storage failures and clear‑on‑submit are handled
          for you.
        </p>
        <div className="hero-cta">
          <div className="install">
            <code>{INSTALL}</code>
            <CopyButton text={INSTALL} />
          </div>
          <a className="btn primary big" href="#recovery">
            Try it below <ArrowDown size={18} aria-hidden />
          </a>
        </div>
        <ul className="badges">
          <li>TypeScript</li>
          <li>React hook</li>
          <li>Framework‑agnostic core</li>
          <li>1 dependency (Dexie)</li>
          <li>MIT</li>
        </ul>
      </div>
      <div className="hero-art" aria-hidden>
        <HeroArt />
      </div>
    </section>
  );
}

function HeroArt() {
  return (
    <svg viewBox="0 0 360 320" className="art">
      <defs>
        <pattern id="lines" width="10" height="18" patternUnits="userSpaceOnUse">
          <path d="M0 17.5h10" stroke="var(--rule)" strokeWidth="1" />
        </pattern>
      </defs>
      <g className="wave">
        <path d="M0 250 Q 45 230 90 250 T 180 250 T 270 250 T 360 250 V320 H0Z" fill="var(--steel-2)" />
        <path d="M0 268 Q 45 248 90 268 T 180 268 T 270 268 T 360 268 V320 H0Z" fill="var(--steel-3)" />
      </g>
      <g className="float">
        <g transform="rotate(-7 180 140)">
          <rect x="105" y="40" width="150" height="190" rx="6" fill="var(--paper-hi)" stroke="var(--ink)" strokeWidth="2.5" />
          <rect x="105" y="40" width="150" height="190" rx="6" fill="url(#lines)" />
          <rect x="122" y="62" width="70" height="9" rx="4" fill="var(--ink)" />
          <rect x="122" y="88" width="112" height="7" rx="3.5" fill="var(--ink-soft)" />
          <rect x="122" y="106" width="96" height="7" rx="3.5" fill="var(--ink-soft)" />
          <rect x="122" y="124" width="104" height="7" rx="3.5" fill="var(--ink-soft)" />
          <rect x="122" y="142" width="54" height="7" rx="3.5" fill="var(--ink-soft)" />
          <path d="M180 142 h 30" stroke="var(--safety-deep)" strokeWidth="3" strokeDasharray="4 5" strokeLinecap="round" className="typing" />
        </g>
        <g transform="translate(232 168)">
          <circle r="52" fill="var(--safety)" stroke="var(--ink)" strokeWidth="2.5" />
          <circle r="25" fill="var(--steel-2)" stroke="var(--ink)" strokeWidth="2.5" />
          {[0, 90, 180, 270].map((a) => (
            <path key={a} d="M -12 -51 A 52 52 0 0 1 12 -51 L 6 -25 A 25 25 0 0 0 -6 -25 Z" fill="#18181b" stroke="var(--ink)" strokeWidth="2" transform={`rotate(${a + 45})`} />
          ))}
        </g>
      </g>
      <g className="sparkles" fill="var(--safety)" stroke="var(--ink)" strokeWidth="1.2" strokeLinejoin="round">
        <path d="M60 70 l4 10 10 4 -10 4 -4 10 -4 -10 -10 -4 10 -4z" />
        <path d="M310 52 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3z" />
        <path d="M300 120 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2z" />
      </g>
    </svg>
  );
}

function Section({
  id,
  number,
  kicker,
  title,
  children,
  aside,
  steps,
}: {
  id: string;
  number: string;
  kicker: string;
  title: string;
  children: ReactNode;
  aside: ReactNode;
  steps: string[];
}) {
  return (
    <section className="feature" id={id} aria-labelledby={`${id}-title`}>
      <div className="feature-intro">
        <span className="num">{number}</span>
        <p className="kicker">{kicker}</p>
        <h2 id={`${id}-title`}>{title}</h2>
        <div className="feature-text">{aside}</div>
        <ol className="steps">
          {steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      </div>
      <div className="feature-stage">{children}</div>
    </section>
  );
}

// ------------------------------------------------------------------ sections

function RecoverySection() {
  const [reloads, setReloads] = useState(0);
  return (
    <Section
      id="recovery"
      number="01"
      kicker="Refresh‑proof"
      title="Close the tab. Come back. It's all still there."
      steps={['Type something in the ticket.', 'Wait for “Saved”, then hit reload in the window (or reload the page).', 'Restore the draft, or start fresh.']}
      aside={
        <p>
          Every change is written as a debounced, versioned snapshot keyed by form and profile. On the next visit the
          person gets an explicit choice. Edits made before they choose are held, never written over the draft.
        </p>
      }
    >
      <div className="stage-grid">
        <BrowserFrame label="Support · Acme" onReload={() => setReloads((n) => n + 1)} testId="frame-recovery">
          <DraftCard key={reloads} spec={ticketForm} dbName={DB.recovery} testId="card-recovery" />
        </BrowserFrame>
        <Inspector dbName={DB.recovery} />
      </div>
    </Section>
  );
}

function TabsSection() {
  return (
    <Section
      id="tabs"
      number="02"
      kicker="Multi‑tab safe"
      title="Two tabs, zero silent overwrites."
      steps={[
        'Type in Tab A and let it save.',
        'Tab B hears about it and offers the newer draft.',
        'Type in Tab B anyway: you get both versions side by side, differences highlighted.',
      ]}
      aside={
        <p>
          Writes are compare‑and‑swap on a revision number inside one IndexedDB transaction, and tabs tell each other
          through <code>BroadcastChannel</code>. These two windows are separate draft controllers on one page; it works
          the same with <a href={typeof window !== 'undefined' ? window.location.href.split('#')[0] + '#tabs' : '#tabs'} target="_blank" rel="noopener">a real second tab</a>.
        </p>
      }
    >
      <div className="stage-grid two">
        <BrowserFrame label="Tab A" accent="a" testId="frame-tab-a">
          <DraftCard spec={noteForm} dbName={DB.tabs} testId="card-tab-a" debounceMs={500} />
        </BrowserFrame>
        <BrowserFrame label="Tab B" accent="b" testId="frame-tab-b">
          <DraftCard spec={noteForm} dbName={DB.tabs} testId="card-tab-b" debounceMs={500} />
        </BrowserFrame>
      </div>
      <Inspector dbName={DB.tabs} />
    </Section>
  );
}

function SubmitSection() {
  return (
    <Section
      id="submit"
      number="03"
      kicker="Clear on submit"
      title="Submit one form. The other keeps its draft."
      steps={['Fill in both forms.', 'Send the ticket.', 'Watch only its record disappear from the inspector.']}
      aside={
        <p>
          <code>clear(revision)</code> deletes exactly the revision that was submitted. A newer draft saved by another
          tab during the request survives, and a late debounced save can't bring the old one back.
        </p>
      }
    >
      <div className="stage-grid">
        <BrowserFrame label="Checkout · Acme" url="shop.example/checkout" testId="frame-submit">
          <div className="two-forms">
            <DraftCard spec={ticketForm} dbName={DB.submit} testId="card-submit-ticket" />
            <DraftCard spec={shippingForm} dbName={DB.submit} testId="card-submit-shipping" />
          </div>
        </BrowserFrame>
        <Inspector dbName={DB.submit} />
      </div>
    </Section>
  );
}

function SchemaSection() {
  const [release, setRelease] = useState<'v1' | 'v2' | 'v3'>('v1');
  const spec = releases[release];
  return (
    <Section
      id="schema"
      number="04"
      kicker="Survives deploys"
      title="Your form changed. Old drafts still make sense."
      steps={[
        'Write a draft on release 1.',
        'Ship release 2: the draft is migrated (body → message).',
        'Ship release 3, which forgot its migration: the person sees a recovery notice and can download the raw draft.',
      ]}
      aside={
        <p>
          Each record stores a <code>schemaVersion</code>. Older drafts pass through your <code>migrate()</code>.
          Drafts that can't be migrated, or were written by a newer release, never crash the page.
        </p>
      }
    >
      <div className="stage-grid">
        <div>
          <div className="segmented" role="tablist" aria-label="App release">
            {(['v1', 'v2', 'v3'] as const).map((r) => (
              <button key={r} role="tab" aria-selected={release === r} className={release === r ? 'on' : ''} onClick={() => setRelease(r)} data-testid={`release-${r}`}>
                Release {r.slice(1)}
              </button>
            ))}
          </div>
          <p className="release-note">{spec.note}</p>
          <BrowserFrame label={`Feedback · release ${release.slice(1)}`} url="app.example/feedback" testId="frame-schema">
            <DraftCard key={release} spec={spec} dbName={DB.schema} testId="card-schema" />
          </BrowserFrame>
        </div>
        <Inspector dbName={DB.schema} />
      </div>
    </Section>
  );
}

function FailuresSection() {
  const faults = useRef<Faults>({ blocked: false, diskFull: false });
  const [state, setState] = useState<Faults>(faults.current);
  const [generation, setGeneration] = useState(0);
  // A blocked database only matters when the controller opens storage, so
  // toggling it re-creates the storage (and with it the controller).
  const storage = useMemo(() => createFaultyStorage(DB.failures, faults), [generation]);

  const toggle = (key: keyof Faults) => {
    const next = { ...faults.current, [key]: !faults.current[key] };
    faults.current = next;
    setState(next);
    if (key === 'blocked') setGeneration((g) => g + 1);
  };

  return (
    <Section
      id="failures"
      number="05"
      kicker="Graceful failure"
      title="When storage lets you down, people still know what's going on."
      steps={['Flip a switch.', 'Type in the form.', 'Read the notice, then flip it back: saving resumes.']}
      aside={
        <p>
          If IndexedDB can't be opened (private mode, blocked site data) the draft lives in memory for this tab and the
          person is told. If a write fails (a full disk), the values are kept and retried on the next change.
        </p>
      }
    >
      <div className="stage-grid">
        <div>
          <div className="switches">
            <Switch label="Block IndexedDB" hint="open() rejects" on={state.blocked} onChange={() => toggle('blocked')} testId="toggle-blocked" />
            <Switch label="Fill the disk" hint="writes throw QuotaExceededError" on={state.diskFull} onChange={() => toggle('diskFull')} testId="toggle-disk" />
          </div>
          <BrowserFrame label="Profile · Acme" url="app.example/profile" testId="frame-failures">
            <DraftCard key={generation} spec={shippingForm} dbName={DB.failures} storage={storage} testId="card-failures" />
          </BrowserFrame>
        </div>
        <Inspector dbName={DB.failures} />
      </div>
    </Section>
  );
}

const people = [
  { id: 'alice', name: 'Alice', color: '#facc15', ink: '#18181b' },
  { id: 'bob', name: 'Bob', color: '#475569', ink: '#ffffff' },
  { id: 'guest', name: 'Guest', color: '#18181b', ink: '#facc15' },
];

function ProfilesSection() {
  const [profile, setProfile] = useState('alice');
  return (
    <Section
      id="profiles"
      number="06"
      kicker="Profile scoped"
      title="Shared computer? Drafts stay with their owner."
      steps={['Write a draft as Alice.', 'Switch to Bob: his form is empty.', 'Switch back: Alice gets hers back.']}
      aside={
        <p>
          Records are keyed by <code>[formId, profile]</code>. Pass the signed‑in user id as <code>profile</code> and one
          person's draft never shows up for another.
        </p>
      }
    >
      <div className="stage-grid">
        <div>
          <div className="people" role="radiogroup" aria-label="Signed-in profile">
            {people.map((p) => (
              <button key={p.id} role="radio" aria-checked={profile === p.id} className={`person ${profile === p.id ? 'on' : ''}`} onClick={() => setProfile(p.id)} data-testid={`profile-${p.id}`}>
                <span className="avatar" style={{ background: p.color, color: p.ink }}>
                  {p.name[0]}
                </span>
                {p.name}
              </button>
            ))}
          </div>
          <BrowserFrame label={`Careers · signed in as ${profile}`} url="jobs.example/apply" testId="frame-profiles">
            <DraftCard key={profile} spec={noteForm} profile={profile} dbName={DB.profiles} testId="card-profiles" />
          </BrowserFrame>
        </div>
        <Inspector dbName={DB.profiles} />
      </div>
    </Section>
  );
}

function Switch({ label, hint, on, onChange, testId }: { label: string; hint: string; on: boolean; onChange: () => void; testId: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} className={`switch ${on ? 'on' : ''}`} onClick={onChange} data-testid={testId}>
      <span className="track">
        <span className="thumb" />
      </span>
      <span>
        <b>{label}</b>
        <small>{hint}</small>
      </span>
    </button>
  );
}

// ------------------------------------------------------------- explainers

function HowItWorks() {
  return (
    <section className="how" id="how">
      <p className="kicker">How it works</p>
      <h2>One record per form, guarded by a revision number.</h2>
      <svg viewBox="0 0 900 230" className="flow" role="img" aria-label="update() is debounced, then written with compare-and-swap to IndexedDB, then announced to other tabs over BroadcastChannel">
        <g className="node">
          <rect x="10" y="70" width="150" height="70" rx="14" />
          <text x="85" y="102">form input</text>
          <text x="85" y="122" className="mono">update(values)</text>
        </g>
        <g className="node">
          <rect x="220" y="70" width="140" height="70" rx="14" />
          <text x="290" y="102">debounce</text>
          <text x="290" y="122" className="mono">400 ms</text>
        </g>
        <g className="node accent">
          <rect x="420" y="50" width="200" height="110" rx="14" />
          <text x="520" y="84">compare‑and‑swap</text>
          <text x="520" y="108" className="mono">stored.rev == mine?</text>
          <text x="520" y="130" className="mono small">yes → write rev+1 · no → conflict</text>
        </g>
        <g className="node">
          <rect x="690" y="20" width="200" height="70" rx="14" />
          <text x="790" y="52">IndexedDB (Dexie)</text>
          <text x="790" y="72" className="mono small">[formId+profile]</text>
        </g>
        <g className="node">
          <rect x="690" y="130" width="200" height="70" rx="14" />
          <text x="790" y="162">BroadcastChannel</text>
          <text x="790" y="182" className="mono small">saved · cleared → other tabs</text>
        </g>
        <g className="arrows">
          <path d="M160 105 H214" />
          <path d="M360 105 H414" />
          <path d="M620 85 L684 60" />
          <path d="M620 125 L684 160" />
        </g>
      </svg>
      <div className="how-grid">
        <div>
          <h3>Statuses you render</h3>
          <p>
            <code>loading</code> → <code>recoverable</code> (restore / discard) → <code>ready</code>. Another tab's save
            turns a clean tab <code>remote-newer</code>, and a tab with edits <code>conflict</code>.
          </p>
        </div>
        <div>
          <h3>Notices you show</h3>
          <p>
            <code>storage-unavailable</code>, <code>write-failed</code>, <code>schema-mismatch</code> and{' '}
            <code>cleared-elsewhere</code>, each with a human sentence you can display as is.
          </p>
        </div>
        <div>
          <h3>The record</h3>
          <p>
            <code>{'{ formId, profile, revision, schemaVersion, updatedAt, tabId, values }'}</code>. Values are never
            sent between tabs, only revision numbers.
          </p>
        </div>
      </div>
    </section>
  );
}

const reactSnippet = `import { useDraftRescue } from 'draft-rescue/react';

function TicketForm({ userId }) {
  const [values, setValues] = useState(empty);
  const draft = useDraftRescue({ formId: 'ticket', profile: userId });

  const onChange = (next) => { setValues(next); draft.save(next); };

  const onSubmit = async () => {
    const revision = await draft.flush();
    await api.send(values);
    await draft.clear(revision);
  };

  if (draft.status.type === 'recoverable') {
    return <RestorePrompt
      onRestore={() => setValues(draft.restore())}
      onDiscard={() => draft.discard()} />;
  }
  if (draft.status.type === 'conflict') {
    return <PickVersion
      mine={draft.status.local}
      theirs={draft.status.remote.values}
      onPick={(c) => draft.resolve(c)} />;
  }
  // …render the form
}`;

const vanillaSnippet = `import { createDraft } from 'draft-rescue';

const draft = createDraft({ formId: 'signup', profile: user.id });
await draft.ready;

if (draft.getSnapshot().status.type === 'recoverable') {
  fillForm(draft.restore());
}

form.addEventListener('input', () => draft.update(readForm()));
draft.subscribe(() => render(draft.getSnapshot()));

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const revision = await draft.flush();
  await send(readForm());
  await draft.clear(revision);
});`;

function GetStarted() {
  const [tab, setTab] = useState<'react' | 'vanilla'>('react');
  const code = tab === 'react' ? reactSnippet : vanillaSnippet;
  return (
    <section className="start" id="start">
      <div className="start-copy">
        <p className="kicker">Get started</p>
        <h2>Five minutes to forms that forgive.</h2>
        <div className="install">
          <code>{INSTALL}</code>
          <CopyButton text={INSTALL} />
        </div>
        <ul className="links-list">
          <li>
            <a href={`${REPO}#readme`}>README and quick start</a>
          </li>
          <li>
            <a href={`${REPO}/blob/main/docs/reference.md`}>API reference, storage schema and conflict rules</a>
          </li>
          <li>
            <a href={`${REPO}/blob/main/docs/acceptance.md`}>How every behaviour on this page is tested</a>
          </li>
          <li>
            <a href={NPM}>Package on npm</a>
          </li>
        </ul>
      </div>
      <div className="code-card">
        <div className="code-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'react'} className={tab === 'react' ? 'on' : ''} onClick={() => setTab('react')}>
            React
          </button>
          <button role="tab" aria-selected={tab === 'vanilla'} className={tab === 'vanilla' ? 'on' : ''} onClick={() => setTab('vanilla')}>
            Any framework
          </button>
          <CopyButton text={code} />
        </div>
        <pre>
          <code>{code}</code>
        </pre>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="footer">
      <span className="buoy small">
        <LifebuoyIcon size={18} />
      </span>
      <p>
        Draft Rescue is open source under the MIT license. Made by <a href="https://afshin.dev">Afshin Haghighatnia</a>.
      </p>
      <p className="footer-links">
        <a href={REPO}>GitHub</a> · <a href={NPM}>npm</a> · <a href={`${REPO}/blob/main/CHANGELOG.md`}>Changelog</a> · Icons by{' '}
        <a href="https://lucide.dev">Lucide</a>
      </p>
    </footer>
  );
}
