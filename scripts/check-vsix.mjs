#!/usr/bin/env node
/**
 * Does the .vsix carry its two runtime dependencies, and nothing else from node_modules?
 *
 * Glass has no bundler: `out/` is plain compiled files that `require('@the-aios/surface-core/…')` at
 * activation. For years the extension had no runtime dependency at all, so it was packaged with
 * `--no-dependencies` and `.vscodeignore` dropped `node_modules/` whole. Packaged that way today
 * the .vsix builds, installs, and fails on its first require, in the operator's editor.
 *
 * Three questions, from the archive itself:
 *   1. every module of the installed @the-aios/surface-core is in the .vsix, with its package.json
 *      (the subpath imports resolve through its `exports`) and its LICENSE, and no other file
 *      of it: no source maps, no type declarations, no cases files;
 *   2. of @xterm/headless (one bundled file), exactly that file, with the SHA-256 written below, its
 *      package.json, and its license in NOTICE: its package has no LICENSE file;
 *   3. nothing else under node_modules is. A second dependency that slips in unannounced ships
 *      to every operator; adding one is a decision, made by listing it here.
 *
 *   node scripts/check-vsix.mjs aios-glass.vsix
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const vsix = process.argv[2];
const fail = (msg) => { console.error(`check-vsix ✗ ${msg}`); process.exit(1); };
if (!vsix || !existsSync(vsix)) fail(`no such file: ${vsix || '(none given)'}`);

/* The runtime dependencies that are allowed inside the .vsix. A new xterm version is a new hash here, on purpose. */
const XTERM = { dep: '@xterm/headless', file: 'lib-headless/xterm-headless.js',
  sha256: '17a90b650cf6b77cce2b98c4063884d43545e4ce177a54b76ccfc906f1aacaed' };
const OWN = ['@the-aios/surface-core'];
const ALLOWED = [...OWN, XTERM.dep];

const entries = execFileSync('unzip', ['-Z1', vsix], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  .split('\n').filter(Boolean);
// control: the listing has to be the extension, or "nothing unexpected" means nothing
if (!entries.includes('extension/out/extension.js')) fail('the archive has no extension/out/extension.js — is this the .vsix?');

const NM = 'extension/node_modules/';
const inModules = entries.filter((e) => e.startsWith(NM) && !e.endsWith('/'));
const stray = inModules.filter((e) => !ALLOWED.some((d) => e.startsWith(`${NM}${d}/`)));
if (stray.length) {
  fail(`the .vsix carries node_modules it should not (${stray.length} file(s)), e.g.:\n  ${stray.slice(0, 8).join('\n  ')}`);
}

for (const dep of OWN) {
  const dist = join(root, 'node_modules', ...dep.split('/'), 'dist');
  if (!existsSync(dist)) fail(`${dep} is not installed here (run npm ci) — cannot tell what the .vsix should carry`);
  const modules = readdirSync(dist).filter((f) => f.endsWith('.js'));
  if (!modules.length) fail(`${dep} is installed with an empty dist/`);
  const missing = [`${NM}${dep}/package.json`, ...modules.map((m) => `${NM}${dep}/dist/${m}`)]
    .filter((f) => !entries.includes(f));
  if (missing.length) {
    fail(`the .vsix is missing ${missing.length} file(s) of ${dep}; the extension would fail on its first require:\n  ${missing.slice(0, 8).join('\n  ')}`);
  }
  /* And only those. In vsce a `!` line in .vscodeignore puts back everything it matches, whatever
     exclusions follow it, so a negation written one level too wide ships the package's source
     maps (which carry its source), its type declarations and its cases files, silently. */
  const allowed = new Set([`${NM}${dep}/package.json`, `${NM}${dep}/LICENSE`, ...modules.map((m) => `${NM}${dep}/dist/${m}`)]);
  const extra = inModules.filter((e) => e.startsWith(`${NM}${dep}/`) && !allowed.has(e));
  if (extra.length) {
    fail(`the .vsix carries ${extra.length} file(s) of ${dep} the extension never loads, e.g.:\n  ${extra.slice(0, 8).join('\n  ')}\n  Only package.json, LICENSE and dist/*.js belong there — check the ! lines in .vscodeignore.`);
  }
  if (!entries.includes(`${NM}${dep}/LICENSE`)) fail(`the .vsix redistributes ${dep} without its LICENSE`);
  console.log(`check-vsix ✓ ${dep}: ${modules.length} modules, package.json and LICENSE are in the .vsix, and nothing else of it`);
}
{
  const base = `${NM}${XTERM.dep}/`, want = [`${base}${XTERM.file}`, `${base}package.json`];
  const have = inModules.filter((e) => e.startsWith(base)).sort();
  if (have.join() !== want.sort().join()) fail(`of ${XTERM.dep} the .vsix should carry exactly:\n  ${want.join('\n  ')}\nit carries:\n  ${have.join('\n  ') || '(nothing)'}`);
  const read = (f) => execFileSync('unzip', ['-p', vsix, f], { maxBuffer: 64 * 1024 * 1024 });
  const sum = createHash('sha256').update(read(`${base}${XTERM.file}`)).digest('hex');
  if (sum !== XTERM.sha256) fail(`${XTERM.dep}/${XTERM.file} is not the file that was reviewed (sha256 ${sum})`);
  const notice = entries.find((e) => /^extension\/NOTICE(\.txt)?$/.test(e));
  if (!notice || !read(notice).toString('utf8').includes('The xterm.js authors')) fail(`the .vsix redistributes ${XTERM.dep} without its license in NOTICE`);
  console.log(`check-vsix ✓ ${XTERM.dep}: the reviewed file, its package.json, and its license in NOTICE`);
}
{
  /* The panels' fonts (#113): every file of media/fonts, the licences with them. */
  const fonts = readdirSync(join(root, 'media', 'fonts')).map((f) => `extension/media/fonts/${f}`);
  const gone = fonts.filter((f) => !entries.includes(f));
  if (gone.length || fonts.filter((f) => f.endsWith('-LICENSE.txt')).length !== 2) fail(`the .vsix is missing fonts or their licences:\n  ${gone.join('\n  ')}`);
  console.log(`check-vsix ✓ the panels' fonts and their two licences (${fonts.length} files)`);
}
console.log(`check-vsix ✓ nothing else from node_modules (${inModules.length} file(s), all allowed)`);
