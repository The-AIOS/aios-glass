/**
 * #288: a `/remote-control` send is settled by the target's registry entry (core/remoteControl): done without typing when
 * Remote Control is already attached, delivered once it is attached after the typing. Claude Code 2.1.347 and later writes
 * no transcript record for the command, so before this every reconnect send ended as a false dead letter 30 min later.
 * The same table runs in the AIOS App's test of its copy.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { isRemoteControlSend, remoteControlSettle } from '../core/remoteControl';

const ROOT = path.join(__dirname, '..', '..');
const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'glass-rc288-'));
fs.mkdirSync(path.join(cfg, 'sessions'));
process.env.CLAUDE_CONFIG_DIR = cfg;
const entry = (extra: Record<string, unknown>) => fs.writeFileSync(path.join(cfg, 'sessions', `${process.pid}.json`),
  JSON.stringify({ pid: process.pid, name: 'heron', sessionId: 's', status: 'idle', ...extra }));

test('#288: what counts as the /remote-control command', () => {
  for (const p of ['/remote-control', '/remote-control heron', '  /remote-control\n', '/rc', '/rc heron']) {
    assert.equal(isRemoteControlSend(p), true, JSON.stringify(p));
  }
  for (const p of ['/remote-controls', '/rcx', 'remote-control', 'please /remote-control', '/resume', '', 'hello /rc']) {
    assert.equal(isRemoteControlSend(p), false, JSON.stringify(p));
  }
});

test('#288: the registry settles only a /remote-control send, and only when Remote Control is attached', () => {
  assert.equal(remoteControlSettle('/remote-control', false, true), 'satisfied', 'attached before typing: done, untyped');
  assert.equal(remoteControlSettle('/remote-control', true, true), 'delivered', 'attached after typing: the proof');
  assert.equal(remoteControlSettle('/remote-control', false, false), 'none', 'detached, not typed yet: type it');
  assert.equal(remoteControlSettle('/remote-control', true, false), 'none', 'typed, not attached yet: keep verifying');
  assert.equal(remoteControlSettle('/remote-control', true, undefined), 'none', 'no live target settles nothing');
  assert.equal(remoteControlSettle('/remote-control', false, undefined), 'none');
  assert.equal(remoteControlSettle('hello', false, true), 'none', 'any other send is verified as before');
  assert.equal(remoteControlSettle('hello', true, true), 'none');
  assert.equal(remoteControlSettle('/compact', true, true), 'none');
});

test('#288: the registry settles only the bare command; with text after it, it is typed and verified like any send', () => {
  for (const p of ['/remote-control', '/rc', '  /remote-control  ', '/rc\n']) {
    assert.equal(remoteControlSettle(p, false, true), 'satisfied', `bare ${JSON.stringify(p)}, attached, not typed`);
  }
  for (const p of ['/remote-control heron', '/rc please look at the build', '/remote-control  x']) {
    assert.equal(remoteControlSettle(p, false, true), 'none', `with text ${JSON.stringify(p)}, attached, not typed: typed, never dropped`);
    assert.equal(remoteControlSettle(p, true, true), 'none', `with text ${JSON.stringify(p)}, typed: its transcript is the proof, not an attachment that may predate it`);
  }
});

test('#288: the registry reader keeps only that Remote Control is attached, never the id', { skip: process.platform === 'win32' }, async () => {
  const { listRunningAgents } = await import('../agents/running');
  const heron = async () => (await listRunningAgents()).find((a) => a.name === 'heron');
  entry({ bridgeSessionId: 'session_0123456789abcdef' });
  assert.equal((await heron())?.remoteControl, true);
  assert.ok(!JSON.stringify(await heron()).includes('session_0123456789abcdef'), 'the bridge id itself is not carried');
  entry({});
  assert.equal((await heron())?.remoteControl, undefined, 'no bridgeSessionId: not attached');
  for (const v of ['', '   ', null, 42, true, {}]) {
    entry({ bridgeSessionId: v });
    assert.equal((await heron())?.remoteControl, undefined, JSON.stringify(v));
  }
});

/* The fulfiller's wiring, read from the source. */
const ext = fs.readFileSync(path.join(ROOT, 'src', 'extension.ts'), 'utf8');
const send = ext.slice(ext.indexOf('const deliverSend = async ('), ext.indexOf('const MY_SURFACE = '));
const settledFn = send.slice(send.indexOf('const settledByRegistry'), send.indexOf('    for (;;) {'));

test('#288 wiring: checked at the top of every pass, before any hold, give-up or type', () => {
  assert.ok(send.length > 1000 && settledFn.length > 50, 'found deliverSend and settledByRegistry');
  const loop = send.slice(send.indexOf('    for (;;) {'));
  const check = loop.indexOf('if (isRc) { const settled = settledByRegistry(await theOne()); if (settled) return settled; }');
  assert.ok(check > 0, 'the check is in the loop');
  assert.ok(check < loop.indexOf('decideSend(await find(),'), 'before the busy/undeliverable decision');
  assert.ok(check < loop.indexOf("if (decision.do === 'undeliverable')"), 'before the send decision\'s dead letter');
  assert.ok(loop.indexOf('if (named.length > 1) {') < check, 'after the same-name stop: an ambiguous name settles nothing');
  assert.ok(check < loop.indexOf('await sendToSession('), 'before typing');
});

test('#288 wiring: after the typing, each verify tick asks the registry before the transcript', () => {
  const verify = send.slice(send.indexOf('const deadline = Date.now() + 20000;'));
  const reg = verify.indexOf('if (isRc) { const settled = settledByRegistry(await theOne()); if (settled) return settled; }');
  assert.ok(reg > 0 && reg < verify.indexOf('const now = count(sid, needle);'), 'registry first, then the transcript');
});

test('#288 wiring: a settled send ends as done, never a dead letter, and only while its file is still ours', () => {
  assert.match(settledFn, /remoteControlSettle\(prompt, !!firstTypedAt,/);
  assert.match(settledFn, /if \(settle === 'none'\) return undefined;/);
  assert.match(settledFn, /if \(heldPath && !fs\.existsSync\(heldPath\)\) return 'gone';/);
  assert.match(settledFn, /return 'verified';/);
  assert.doesNotMatch(settledFn, /'undeliverable'|'release'|'no-terminal'|sendToSession/, 'never a dead letter, a hand-off or a type');
  assert.match(send, /const isRc = isRemoteControlSend\(prompt\);/);
});

test('two live sessions with the same name: nothing is typed and the registry settles nothing, in the App\'s words', () => {
  assert.match(send, /const sameName = async \(\) => \(await listRunningAgents\(\)\)\.filter\(\(a\) => a\.name === name\);/);
  assert.match(send, /const theOne = async \(\) => \{ const hits = await sameName\(\); return hits\.length === 1 \? hits\[0\] : undefined; \};/,
    'the settle reads the one session with the name, or none');
  const loop = send.slice(send.indexOf('    for (;;) {'));
  const stop = loop.indexOf('if (named.length > 1) {');
  assert.ok(stop > 0, 'checked in the loop');
  assert.ok(stop < loop.indexOf('settledByRegistry('), 'before any settle');
  assert.ok(stop < loop.indexOf('decideSend('), 'before the send decision');
  assert.ok(stop < loop.indexOf('await sendToSession('), 'before typing');
  const block = loop.slice(stop, loop.indexOf("return 'undeliverable';", stop) + 30);
  assert.match(block, /lastSendReason = firstTypedAt \? ambiguousAfterTypedReason\(name, names\) : ambiguousReason\(name, names\);/,
    'the shared wording: not delivered, or typed once and may have arrived');
  assert.match(block, /return 'undeliverable';/);
  assert.match(ext, /import \{ ambiguousReason, ambiguousAfterTypedReason \} from '@the-aios\/surface-core\/nameResolve';/);
  for (const m of send.matchAll(/settledByRegistry\(([^)]*\))\)/g)) if (m[1] !== 'a: { remoteControl?: true } | undefined') assert.equal(m[1], 'await theOne()', 'every settle reads through theOne');
});
