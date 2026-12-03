#!/usr/bin/env node
// Install smoke test: pack the library, install the tarball into a clean
// consumer project and check that ESM, CommonJS and TypeScript consumers work.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const work = join(root, '.smoke');
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });

rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

run('npm', ['run', 'build'], root);
run('npm', ['pack', '--pack-destination', work], root);
const tarball = readdirSync(work).find((f) => f.endsWith('.tgz'));
if (!tarball) throw new Error('npm pack produced no tarball');

const app = join(work, 'consumer');
mkdirSync(app);
writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'consumer', private: true, type: 'module' }, null, 2));
run('npm', ['install', '--no-audit', '--no-fund', join(work, tarball), 'fake-indexeddb', 'typescript@5', 'react', '@types/react'], app);

writeFileSync(
  join(app, 'esm.mjs'),
  `import 'fake-indexeddb/auto';
import { createDraft } from 'draft-rescue';
import { useDraftRescue } from 'draft-rescue/react';
if (typeof useDraftRescue !== 'function') throw new Error('react entry missing');
const a = createDraft({ formId: 'smoke', debounceMs: 0 });
await a.ready;
a.update({ hello: 'world' });
const revision = await a.flush();
a.destroy();
const b = createDraft({ formId: 'smoke' });
await b.ready;
const status = b.getSnapshot().status;
if (status.type !== 'recoverable' || status.draft.values.hello !== 'world') throw new Error('draft not recovered');
b.restore();
if (!(await b.clear(revision))) throw new Error('clear failed');
b.destroy();
console.log('esm ok: saved, recovered and cleared revision', revision);
`,
);
writeFileSync(
  join(app, 'cjs.cjs'),
  `require('fake-indexeddb/auto');
const { createDraft, createMemoryStorage } = require('draft-rescue');
require('draft-rescue/react');
(async () => {
  const d = createDraft({ formId: 'cjs', storage: createMemoryStorage(), channel: false });
  await d.ready;
  d.update({ ok: true });
  if ((await d.flush()) !== 1) throw new Error('cjs write failed');
  d.destroy();
  console.log('cjs ok');
})().catch((e) => { console.error(e); process.exit(1); });
`,
);
writeFileSync(
  join(app, 'types.ts'),
  `import { createDraft, type DraftSnapshot } from 'draft-rescue';
import { useDraftRescue, type UseDraftRescueResult } from 'draft-rescue/react';
interface Values { email: string }
const draft = createDraft<Values>({ formId: 'typed', schemaVersion: 2, migrate: (v, from) => v });
const snap: DraftSnapshot<Values> = draft.getSnapshot();
if (snap.status.type === 'conflict') { const email: string = snap.status.local.email; void email; }
type Hook = UseDraftRescueResult<Values>;
const check: (o: { formId: string }) => Hook = useDraftRescue<Values>;
void check;
`,
);
writeFileSync(
  join(app, 'tsconfig.json'),
  JSON.stringify({ compilerOptions: { strict: true, noEmit: true, module: 'NodeNext', moduleResolution: 'NodeNext', target: 'ES2022', lib: ['ES2022', 'DOM'], skipLibCheck: false } }),
);

run('node', ['esm.mjs'], app);
run('node', ['cjs.cjs'], app);
run('npx', ['tsc', '-p', '.'], app);
console.log('\nsmoke test passed');
