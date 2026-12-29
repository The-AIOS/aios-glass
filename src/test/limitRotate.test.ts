/**
 * #90: a session that stops on the usage limit. The real follower over throwaway transcripts and a throwaway inbox; the accounts,
 * the clock and the process table are stand-ins, so nothing is switched and nothing is typed.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { AccountRow } from '@the-aios/surface-core/accounts';
import { LIMIT_SAYS, LIMIT_TICK_MS, LimitFollower, limitText, writeResume, type LimitDeps, type LimitNotice } from '../agents/limitRotate';

const WORDS = "You've hit your 5-hour limit · resets 1:30pm (America/New_York)";
const limit = (text = WORDS) => ({ type: 'assistant', isApiErrorMessage: true, error: 'rate_limit', message: { content: [{ type: 'text', text }] } });
const prompt = { type: 'user', message: { content: 'go on' } };
const said = { type: 'assistant', message: { content: [{ type: 'text', text: WORDS }] } };
const quoted = { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'x', content: WORDS }] } };
const A = 'a@example.com', B = 'b@example.com';
const row = (email: string, state: string) => ({ email, state, rotation: true }) as unknown as AccountRow;

function world(names: string[], over: Partial<LimitDeps> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'limit-')), inbox = path.join(dir, 'inbox');
  fs.mkdirSync(inbox);
  const file = (id: string) => path.join(dir, `${id}.jsonl`);
  const w = {
    account: A, now: 1_800_000_000_000, log: '', live: [...names], here: new Set(names), asked: 0, switches: [] as string[], told: [] as LimitNotice[], lines: [] as string[],
    rule: { rows: [row(A, 'active'), row(B, 'available')], rotationEnabled: true as boolean | null, pausedUntil: null as number | null },
    add: (id: string, ...recs: unknown[]) => fs.appendFileSync(file(id), recs.map((r) => JSON.stringify(r) + '\n').join('')),
    sent: () => fs.readdirSync(inbox).map((f) => JSON.parse(fs.readFileSync(path.join(inbox, f), 'utf8')) as Record<string, string>).map((r) => `${r.action} ${r.name} ${r.surface}: ${r.prompt}`).sort(),
    look: async (n = 1) => { for (let i = 0; i < n; i++) { w.now += LIMIT_TICK_MS; await follower.tick(); } },
    end: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
  const follower = new LimitFollower({
    sessions: async () => w.live.map((name, i) => ({ sessionId: name, name, pid: i + 2 })), inThisWindow: async () => w.here, account: () => w.account, transcript: file,
    rule: async () => { w.asked++; return w.rule; }, swapLog: () => w.log,
    switchTo: async (to) => { w.switches.push(to); w.account = to; return { ok: true }; },
    resume: (name) => writeResume(inbox, name), tell: (n) => { w.told.push(n); }, log: (l) => { w.lines.push(l); }, now: () => w.now, ...over,
  });
  for (const n of names) w.add(n, prompt, limit());   // a limit from before Glass looked is history
  return w;
}

test('a limit switches once, and each stopped session gets one line', async () => {
  const w = world(['one', 'two', 'busy']);
  await w.look(2);
  assert.deepEqual([w.asked, w.switches, w.told], [0, [], []], 'history triggers nothing');
  w.add('one', prompt, limit()); w.add('two', prompt, limit()); w.add('busy', prompt);
  await w.look();
  assert.deepEqual(w.switches, [B], 'one switch for both');
  await w.look(6);
  assert.deepEqual(w.sent(), ['send one glass: continue', 'send two glass: continue']);
  assert.deepEqual(w.told, [{ say: 'switched', kind: 'fiveHour', n: 2 }], 'the operator is told once');
  w.end();
});

test('the phrase in a reply or in a file it read triggers nothing', async () => {
  const w = world(['one']);
  await w.look(); w.add('one', prompt, said, quoted); await w.look(4);
  assert.deepEqual([w.asked, w.switches, w.sent(), w.told], [0, [], [], []]);
  w.end();
});

test('no account available: told once, with the reset, and nothing is switched; later one is, and the session continues', async () => {
  const w = world(['one']);
  w.rule = { ...w.rule, rows: [row(A, 'active'), row(B, 'capped')] };
  await w.look(); w.add('one', limit()); await w.look(45);
  assert.deepEqual(w.told, [{ say: 'noAccount', kind: 'fiveHour', resets: '1:30pm (America/New_York)' }]);
  assert.deepEqual([w.switches, w.sent()], [[], []]);
  assert.ok(w.asked >= 2 && w.asked <= 4, `asked again every few minutes, not every look (${w.asked})`);
  w.rule = { ...w.rule, rows: [row(A, 'active'), row(B, 'available')] };
  await w.look(24);
  assert.deepEqual([w.switches, w.sent()], [[B], ['send one glass: continue']]);
  w.end();
});

test('rotation off, paused, in its cooldown, or not said: nothing is switched and nobody is told', async () => {
  for (const [why, set] of [
    ['off', (w: ReturnType<typeof world>) => { w.rule = { ...w.rule, rotationEnabled: false }; }],
    ['paused', (w: ReturnType<typeof world>) => { w.rule = { ...w.rule, pausedUntil: w.now / 1000 + 3600 }; }],
    ['cooldown', (w: ReturnType<typeof world>) => { w.log = JSON.stringify({ action: 'rotate', rc: 0, ts: w.now / 1000 - 60 }); }],
    ['unknown', (w: ReturnType<typeof world>) => { w.rule = { ...w.rule, rotationEnabled: null }; }],
  ] as const) {
    const w = world(['one']);
    set(w); await w.look(); w.add('one', limit()); await w.look(3);
    assert.deepEqual([w.asked, w.switches, w.sent(), w.told], [1, [], [], []], why);
    assert.match(w.lines.join('\n'), new RegExp(`\\(${why}\\)`));
    w.end();
  }
});

test('the account changed elsewhere: what stopped continues, what was prompted again does not', async () => {
  const w = world(['stopped', 'prompted', 'again']);
  w.rule = { ...w.rule, rotationEnabled: false };
  await w.look(); for (const n of w.live) w.add(n, limit());
  await w.look(); w.add('stopped', quoted); w.add('prompted', prompt); w.add('again', prompt, limit('You\'ve hit your weekly limit'));
  await w.look(); w.account = B; await w.look(5);
  assert.deepEqual(w.sent(), ['send again glass: continue', 'send stopped glass: continue']);
  assert.deepEqual(w.told, [{ say: 'changed', kind: 'fiveHour', n: 2 }]);
  w.end();
});

test('a session that stops between a look and the account change continues with the others', async () => {
  let late = () => {};
  const w: ReturnType<typeof world> = world(['one', 'two'], { rule: async () => { w.asked++; late(); late = () => {}; return w.rule; } });
  w.rule = { ...w.rule, rows: [row(A, 'active'), row(B, 'available'), row('c@example.com', 'available')] };
  await w.look(); late = () => w.add('two', limit()); w.add('one', limit());
  await w.look(3);
  assert.deepEqual([w.switches, w.sent()], [[B], ['send one glass: continue', 'send two glass: continue']], 'Glass switched');
  await w.look(70);
  assert.deepEqual([w.switches, w.sent().length], [[B], 2], 'and never away from the new account');
  w.end();

  const e = world(['one']);
  await e.look(); e.add('one', limit()); e.account = B;
  await e.look(3);
  assert.deepEqual([e.switches, e.sent()], [[], ['send one glass: continue']], 'something else changed it');
  e.add('one', user('continue'), limit()); e.rule = { ...e.rule, rows: [row(A, 'available'), row(B, 'active')] };
  await e.look(3);
  assert.deepEqual([e.switches, e.sent().length], [[A], 2], 'a stop under the new account is then read as one');
  e.end();
});

test('a stop while the account cannot be read is taken up once it can', async () => {
  const w = world(['one']);
  await w.look(); w.account = ''; await w.look(); w.add('one', limit()); await w.look(2);
  assert.deepEqual([w.asked, w.switches, w.sent()], [0, [], []]);
  w.account = A; await w.look(3);
  assert.deepEqual([w.switches, w.sent()], [[B], ['send one glass: continue']]);
  w.end();
});

const user = (content: unknown, more: object = {}) => ({ type: 'user', message: { role: 'user', content }, ...more });
const reply = (more: object = {}, message: object = {}) => ({ type: 'assistant', message: { role: 'assistant', model: 'claude-opus-5-6', content: [{ type: 'text', text: 'Done.' }], ...message }, ...more });
/* Records as Claude Code writes them, the contents replaced. A local command starts no turn; a plugin's command does. */
const local = (name: string, out: string) => [
  user('<local-command-caveat>Caveat: the messages below were generated by the user while running local commands.</local-command-caveat>', { isMeta: true }),
  user(`<command-name>/${name}</command-name>\n            <command-message>${name}</command-message>\n            <command-args></command-args>`), user(`<local-command-stdout>${out}</local-command-stdout>`)];
const today = user('<command-message>aios:today</command-message>\n<command-name>/aios:today</command-name>');

/** What came after the limit, and whether the session is told to continue once the account has changed. */
const TABLE: [string, object[], boolean][] = [
  ['prompt', [prompt], false],
  ['nothing', [], true],
  ['tool-result', [user([{ type: 'tool_result', tool_use_id: 'x', content: 'go on' }])], true],
  ['prompt-then-limit', [prompt, limit()], true],
  ['prompt-answer-limit', [prompt, reply(), limit()], true],
  ['login', local('login', 'Login successful'), true],
  ['usage', local('usage', 'Usage'), true],
  ['esc', [user([{ type: 'text', text: '[Request interrupted by user]' }])], true],
  ['login-then-prompt', [...local('login', 'Login successful'), prompt], false],
  ['command-with-answer', [today, reply()], false],
  ['command-named-first-with-answer', [local('compact', '')[1], reply()], false],
  ['another-api-error', [reply({ isApiErrorMessage: true, error: 'overloaded' })], true],
  ['a-line-claude-code-wrote-itself', [reply({}, { model: '<synthetic>' })], true],
  ['a-subagents-answer', [reply({ isSidechain: true })], true],
];

test('each thing that can follow a limit, read together with it and later', async () => {
  const w = world(TABLE.flatMap(([n]) => [`${n}-1`, `${n}-2`]));
  w.rule = { ...w.rule, rotationEnabled: false };
  await w.look(); for (const [n, after] of TABLE) { w.add(`${n}-1`, limit(), ...after); w.add(`${n}-2`, limit()); }
  await w.look(); for (const [n, after] of TABLE) w.add(`${n}-2`, ...after);
  await w.look(); w.account = B; await w.look(3);
  assert.deepEqual(w.sent(), TABLE.filter(([, , told]) => told).flatMap(([n]) => [`send ${n}-1 glass: continue`, `send ${n}-2 glass: continue`]).sort());
  w.end();
});

test('only this window\'s sessions: another window\'s limit neither switches nor is resumed here', async () => {
  const w = world(['mine', 'theirs']);
  w.here = new Set(['mine']);
  await w.look(); w.add('theirs', limit()); await w.look(3);
  assert.deepEqual([w.asked, w.switches], [0, []]);
  w.add('mine', limit()); await w.look(4);
  assert.deepEqual([w.switches, w.sent()], [[B], ['send mine glass: continue']]);
  w.end();
});

test('somebody else switches first: this window switches nothing more, and still resumes its own', async () => {
  const w = world(['one'], { rule: async () => { w.account = B; return w.rule; } });
  await w.look(); w.add('one', limit()); await w.look(4);
  assert.deepEqual([w.switches, w.sent(), w.told.map((n) => n.say)], [[], ['send one glass: continue'], ['changed']]);
  w.end();
  const busy = world(['one'], { switchTo: async () => ({ ok: false, busy: true }) });
  await busy.look(); busy.add('one', limit()); await busy.look(3);
  assert.deepEqual([busy.told, busy.sent()], [[], []], 'the lock is taken: quiet, asked again later');
  busy.end();
  const failed = world(['one'], { switchTo: async () => ({ ok: false, message: 'no' }) });
  await failed.look(); failed.add('one', limit()); await failed.look(45);
  assert.deepEqual(failed.told, [{ say: 'switchFailed', kind: 'fiveHour' }], 'told once');
  failed.end();
});

test('a session that ended, or has no name to send to, gets no line; looks never overlap', { timeout: 10_000 }, async () => {
  const w = world(['gone', '(unnamed)']);
  w.rule = { ...w.rule, rotationEnabled: false };
  await w.look(); for (const n of w.live) w.add(n, limit());
  await w.look(); w.live = ['(unnamed)']; w.account = B; await w.look(4);
  assert.deepEqual([w.sent(), w.told], [[], [{ say: 'changed', kind: 'fiveHour', n: 0 }]]);
  w.end();
  let open: (() => void) | undefined;
  const slow = world(['one'], { rule: () => new Promise((r) => { slow.asked++; open = () => r(slow.rule); }) });
  await slow.look(); slow.add('one', limit()); slow.now += LIMIT_TICK_MS;
  const first = slow.look(); await new Promise((r) => setTimeout(r, 20)); await slow.look(30);
  assert.equal(slow.asked, 1); open!(); await first; assert.deepEqual(slow.switches, [B]);
  slow.end();
});

test('every language says it, and every place is filled', () => {
  for (const loc of ['', '.es', '.fr', '.pt-br', '.el']) {
    const b = JSON.parse(fs.readFileSync(`l10n/bundle.l10n${loc}.json`, 'utf8')) as Record<string, string>;
    for (const s of Object.values(LIMIT_SAYS)) assert.deepEqual((b[s] ?? '').match(/\{\w+\}/g)?.sort() ?? b[s], s.match(/\{\w+\}/g)?.sort() ?? b[s] ?? 'missing', `${loc} ${s}`);
    for (const say of ['switched', 'changed', 'noAccount', 'noAccountNoReset', 'switchFailed'] as const) assert.doesNotMatch(limitText({ say, kind: 'weekly', n: 2, resets: '9am' }, (s) => b[s] ?? s), /[{}]/);
  }
});

test('wired inside the bus switch, on this window\'s sessions, with the framework\'s own switch and no words of its own', () => {
  const ext = fs.readFileSync('src/extension.ts', 'utf8'), at = ext.indexOf('new LimitFollower<RunningAgent>({');
  assert.ok(at > ext.indexOf('if (!busDisabled) {') && at < ext.indexOf('}   // end if (!busDisabled)'), 'with the bus off there is nothing to resume through');
  const wiring = ext.slice(at, ext.indexOf('clearInterval(limitTimer)', at));
  for (const part of ['inThisWindow: sessionsInMyTabs', 'account: currentAnthropicAccount', 'rule: rotationRuleNow', "switchTo: (email) => swapAccount(email, 'usage limit (AIOS Glass)')", 'writeResume(spawnInboxDir, name)', 'limitText(n, t)', '}, LIMIT_TICK_MS)']) assert.ok(wiring.includes(part), part);
  const run = fs.readFileSync('src/rituals/runner.ts', 'utf8'), from = run.indexOf('export async function swapAccount(');
  const swap = run.slice(from, run.indexOf('\n}\n', from));
  assert.match(swap, /execFile\(bash, \[script, 'switch', email\]/);
  assert.match(run, /const SEAT_BUSY = 75;/);
  assert.doesNotMatch(swap, /show(Warning|Information|Error)Message|setStatusBarMessage/, 'the caller tells the operator');
  assert.match(fs.readFileSync('src/home/config.ts', 'utf8'), /await refreshAccounts\(\);\n\s+const c = accountsCache, said = frameworkHasAvailability\(\) && !c\.error;/, 'an answer that failed is not a rule');
});

/* The same number is in the AIOS App (src/test/limitRotate.test.ts): whoever changes one of these texts changes it in both, and then this. */
test('one session and none have words of their own, the same as in the App (The-AIOS/aios-app#465)', async () => {
  const all: string[] = [];
  for (const loc of ['', 'es.', 'pt-br.', 'fr.', 'el.']) {
    const b = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'l10n', `bundle.l10n.${loc}json`), 'utf8')) as Record<string, string>;
    for (const say of ['switched', 'changed'] as const) {
      all.push(b[LIMIT_SAYS[say]], b[LIMIT_SAYS[`${say}1`]], b[LIMIT_SAYS[`${say}0`]]);
      const [two, one, none] = [2, 1, 0].map((n) => limitText({ say, kind: 'fiveHour', n }, (s) => b[s] ?? s));
      assert.match(two, /\b2\b/); assert.match(one, /\b1\b/); assert.match(none, /continue/); assert.doesNotMatch(none, /\b0\b/);
    }
  }
  assert.equal(createHash('sha256').update(all.join('\n')).digest('hex').slice(0, 16), '7d982887f632998c');

  const w = world(['(unnamed)']);
  await w.look(); w.add('(unnamed)', limit()); await w.look(6);
  assert.deepEqual([w.sent(), w.told], [[], [{ say: 'switched', kind: 'fiveHour', n: 0 }]], 'a session with no name is not sent the line, and the notice counts none');
  assert.match(limitText(w.told[0], (s) => s), /^Switched .*, but no session was resumed\./);
  w.end();
});
