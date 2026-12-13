/**
 * Publishing to Open VSX holds no stored token (#50): the publish job, in the `release` environment,
 * exchanges a short-lived GitHub OIDC identity for a publishing token that expires within minutes.
 * Everything that runs third-party code (npm ci, the compile, vsce) is in a separate build job that
 * holds no identity and no write token. These pins are the workflow's security shape; aios-security
 * reads every change to it.
 */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';

const ROOT = path.join(__dirname, '..', '..');
const wf = (): string => fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'publish.yml'), 'utf8');
/** What runs, not what the comments say. */
const code = (y: string): string => y.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
/** One job's block: from its key to the next job's key (or the end). */
function job(y: string, name: string): string {
  const start = y.indexOf(`\n  ${name}:\n`);
  assert.ok(start >= 0, `job ${name}`);
  const rest = y.slice(start + 1);
  const next = rest.slice(1).search(/\n {2}[a-z][a-z0-9-]*:\n/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

test('two jobs: build makes the package, publish (needs build) publishes it', () => {
  const y = wf();
  assert.match(y, /\npermissions: \{\}\n/, 'nothing at the workflow level');
  assert.deepEqual([...code(y).matchAll(/\n {2}([a-z][a-z0-9-]*):\n/g)].map((m) => m[1]), ['push', 'build', 'publish']);
  assert.match(job(y, 'publish'), /\n {4}needs: build\n/);
  /* Triggers unchanged: a v* tag or a manual run. */
  assert.match(y, /\non:\n {2}push:\n {4}tags: \['v\*'\]\n {2}workflow_dispatch: \{\}\n/);
  assert.doesNotMatch(y, /pull_request/);
});

test('both jobs run only from a v* tag: a manual run from main neither builds nor publishes', () => {
  const y = wf();
  for (const name of ['build', 'publish']) {
    assert.match(code(job(y, name)), /\n {4}if: startsWith\(github\.ref, 'refs\/tags\/v'\)\n/, `${name} is gated on a v* tag`);
  }
});

test('the build job runs the third-party code with nothing to publish with', () => {
  const b = code(job(wf(), 'build'));
  assert.match(b, /\n {4}permissions:\n {6}contents: read\n/, 'a read-only token');
  assert.doesNotMatch(b, /id-token|contents: write|environment:|secrets\./, 'no identity, no write, no secret');
  assert.match(b, /uses: actions\/checkout@v\d+\n {8}with:\n {10}persist-credentials: false\n/, 'no credential left in .git/config');
  /* Without --no-dependencies: the .vsix carries @the-aios/surface-core, and check-vsix holds it to that. */
  assert.match(b, /npm ci --ignore-scripts --prefix tools\/vsce\n {10}tools\/vsce\/node_modules\/\.bin\/vsce package -o aios-glass\.vsix\n/, 'vsce from its committed lockfile');
  assert.match(b, /run: node scripts\/check-vsix\.mjs aios-glass\.vsix\n/, 'the .vsix is checked before its sum is taken');
  assert.doesNotMatch(b, /npx/, 'never a bare npx');
  assert.match(b, /SUM=\$\(sha256sum aios-glass\.vsix \| cut -d' ' -f1\)/);
  assert.match(b, /echo "sha256=\$SUM" >> "\$GITHUB_OUTPUT"/);
  assert.match(b, /sha256: \$\{\{ steps\.sum\.outputs\.sha256 \}\}/);
});

test('the publish job: release environment, exactly contents + id-token write, no npm install of the extension, checks the hash, ovsx from its lockfile, no token', () => {
  const p = code(job(wf(), 'publish'));
  assert.match(p, /\n {4}environment: release\n/);
  assert.match(p, /\n {4}permissions:\n {6}contents: write\n {6}id-token: write\n {4}steps:\n/, 'exactly these two');
  assert.equal((code(wf()).match(/id-token: write/g) || []).length, 1, 'only this job can mint the identity');
  assert.match(p, /uses: actions\/checkout@v\d+\n {8}with:\n {10}persist-credentials: false\n/);
  assert.doesNotMatch(p, /npm run compile|vsce|npx/, 'no build, no vsce, no bare npx');
  assert.deepEqual([...p.matchAll(/npm (?:ci|install)[^\n]*/g)].map((m) => m[0]), ['npm ci --ignore-scripts --prefix tools/ovsx'], 'one install: the ovsx tools folder');
  /* The hash check comes before the publish. */
  const sum = p.indexOf('echo "$SHA256  aios-glass.vsix" | sha256sum -c -');
  const pub = p.indexOf('tools/ovsx/node_modules/.bin/ovsx publish aios-glass.vsix --trusted-publishing');
  assert.ok(sum > 0 && pub > sum, 'the package is checked against the build job\'s SHA-256 before publishing');
  assert.match(p, /SHA256: \$\{\{ needs\.build\.outputs\.sha256 \}\}/);
  assert.match(p, /npm ci --ignore-scripts --prefix tools\/ovsx\n {10}tools\/ovsx\/node_modules\/\.bin\/ovsx publish aios-glass\.vsix --trusted-publishing\n/);
  /* No token in any form: a token (-p or OVSX_PAT) would win over the OIDC exchange. */
  assert.doesNotMatch(code(wf()), /secrets\.|OVSX_TOKEN|OVSX_PAT/);
  for (const l of code(wf()).split('\n').filter((x) => /\bovsx\b/.test(x))) assert.doesNotMatch(l, /\s-p(\s|$)|--pat\b/, l.trim());
});

test('the tools are pinned exactly, from committed lockfiles, and never ship in the .vsix', () => {
  for (const [dir, pkg, ver] of [['ovsx', 'ovsx', '1.4.0'], ['vsce', '@vscode/vsce', '4.1.1']]) {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', dir, 'package.json'), 'utf8')) as { private?: boolean; dependencies: Record<string, string> };
    assert.equal(manifest.private, true);
    assert.deepEqual(manifest.dependencies, { [pkg]: ver }, `${dir}: one dependency, an exact version`);
    const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', dir, 'package-lock.json'), 'utf8')) as { packages: Record<string, { version?: string; integrity?: string }> };
    const entry = lock.packages[`node_modules/${pkg}`];
    assert.equal(entry.version, ver, `${dir}: the lockfile resolves it`);
    assert.match(String(entry.integrity), /^sha512-/, `${dir}: with its integrity`);
  }
  assert.match(fs.readFileSync(path.join(ROOT, '.vscodeignore'), 'utf8'), /^tools\/\*\*$/m, 'the tools never ship in the package');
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
