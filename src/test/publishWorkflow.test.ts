/**
 * Publishing to Open VSX holds no stored token (#50): the publish job, in the `release` environment,
 * exchanges a short-lived GitHub OIDC identity for a publishing token that expires within minutes.
 * These pins are the workflow's security shape; aios-security reads every change to it.
 */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';

const ROOT = path.join(__dirname, '..', '..');
const wf = (): string => fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'publish.yml'), 'utf8');

test('the publish passes no token, so ovsx exchanges the OIDC identity (a token, -p or OVSX_PAT, would win)', () => {
  const y = wf();
  assert.match(y, /\n {8}run: npx --yes ovsx@\d+\.\d+\.\d+ publish aios-glass\.vsix --trusted-publishing\n/, 'pinned ovsx, trusted publishing');
  const code = y.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');   // what runs, not what the comments say
  assert.doesNotMatch(code, /secrets\./, 'no secret is read anywhere in the workflow');
  assert.doesNotMatch(code, /OVSX_TOKEN|OVSX_PAT/, 'no token in the environment of any step');
  for (const l of code.split('\n').filter((x) => /\bovsx\b/.test(x))) assert.doesNotMatch(l, /\s-p(\s|$)|--pat\b/, `no token on the command line: ${l.trim()}`);
  assert.doesNotMatch(y, /npx --yes ovsx publish/, 'never an unpinned ovsx');
});

test('only the publish job can mint an identity token, and only in the release environment', () => {
  const y = wf();
  assert.match(y, /\npermissions: \{\}\n/, 'nothing at the workflow level');
  const job = y.slice(y.indexOf('\n  publish:\n'));
  assert.match(job, /\n {4}environment: release\n/);
  assert.match(job, /\n {4}permissions:\n(?: {6}#[^\n]*\n)* {6}contents: write\n(?: {6}#[^\n]*\n)* {6}id-token: write\n {4}steps:\n/, 'exactly contents: write and id-token: write');
  assert.equal((y.match(/id-token: write/g) || []).length, 1);
  /* Triggers unchanged: a v* tag or a manual run, and the environment admits only main or v* tags. */
  assert.match(y, /\non:\n {2}push:\n {4}tags: \['v\*'\]\n {2}workflow_dispatch: \{\}\n/);
  assert.doesNotMatch(y, /pull_request/);
});

test('the docs give the exact trusted-publisher fields, pin the environment, and retire the old token', () => {
  const pub = fs.readFileSync(path.join(ROOT, 'PUBLISHING.md'), 'utf8');
  assert.match(pub, /https:\/\/open-vsx\.org\/user-settings\/trusted-publishers/);
  for (const row of ['| Organization or User name | `The-AIOS` |', '| Repository name | `aios-glass` |', '| Workflow filename | `publish.yml` |', '| Environment name (optional) | `release` (always fill it in) |']) {
    assert.ok(pub.includes(row), row);
  }
  assert.match(pub, /gh secret delete OVSX_TOKEN --env release --repo The-AIOS\/aios-glass/);
  assert.doesNotMatch(pub, /gh secret set OVSX_TOKEN/, 'no step creates the token any more');
  const sec = fs.readFileSync(path.join(ROOT, 'SECURITY.md'), 'utf8');
  assert.match(sec, /The publish workflow reads no stored token/);
  assert.doesNotMatch(sec, /lives only as a secret of the `release` environment/);
});
