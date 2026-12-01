/* A kill for a session that already ended closes the terminal that session left, by a ledger of
   which session each terminal last held — never by a name (The-AIOS/aios-glass#40). */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { killPlan, killReport, killLeftOpen, noteTab, pruneLedger, tabsLeftBy, childrenOf, runningIn, renamedTabs, retitleTab, type TabLedger } from '../rituals/endedTabs';
import { parsePpidTable } from '../rituals/terminalMatch';
import { readTtyTable } from '../agents/ppidTable';

// shells 100 and 200 are terminals; 300 runs under shell 200
const TABLE = parsePpidTable(['  100 1', '  200 1', '  300 200'].join('\n'));

test('a live session with its terminal here is disposed; live elsewhere goes to spawn-kill', () => {
  assert.deepEqual(killPlan({ terminalHere: true, live: true, left: [], ppidOf: TABLE }), { do: 'dispose' });
  assert.deepEqual(killPlan({ terminalHere: false, live: true, left: [], ppidOf: TABLE }), { do: 'spawn-kill' });
});

test('an ended session closes the terminal it left, and opens no spawn-kill terminal', () => {
  assert.deepEqual(killPlan({ terminalHere: false, live: false, left: [100], ppidOf: TABLE }), { do: 'close-left', close: [100], busy: [], renamed: [] });
});

test('a terminal with something running in its shell is not closed, and is named', () => {
  assert.deepEqual(killPlan({ terminalHere: false, live: false, left: [200], ppidOf: TABLE }),
    { do: 'close-left', close: [], busy: [{ shellPid: 200, running: [300] }], renamed: [] });
  assert.deepEqual(killPlan({ terminalHere: false, live: false, left: [100, 200], ppidOf: TABLE }),
    { do: 'close-left', close: [100], busy: [{ shellPid: 200, running: [300] }], renamed: [] }, 'the idle one closes, the busy one stays');
});

test('when the process table could not be read, an idle shell cannot be told from a busy one: nothing is closed', () => {
  assert.deepEqual(killPlan({ terminalHere: false, live: false, left: [100], ppidOf: new Map() }),
    { do: 'close-left', close: [], busy: [{ shellPid: 100, running: [] }], renamed: [] });
});

test('an ended session that left no terminal does nothing: no spawn-kill terminal for nothing to kill', () => {
  assert.deepEqual(killPlan({ terminalHere: false, live: false, left: [], ppidOf: TABLE }), { do: 'nothing' });
});

test('the ledger names a terminal by its shell pid, never by a name that resembles the session', () => {
  let ledger: TabLedger = {};
  ledger = noteTab(ledger, 100, { name: 'ingest', sessionId: 's-1' });
  ledger = noteTab(ledger, 200, { name: 'ingest-notes' });
  assert.deepEqual(tabsLeftBy(ledger, 'ingest', [100, 200]), [100], 'ingest-notes is another session');
  assert.deepEqual(tabsLeftBy(ledger, 'notes', [100, 200]), []);
  assert.deepEqual(tabsLeftBy(ledger, 'ingest', [200]), [], 'a terminal that is no longer open is not offered');
});

test('a newer session in the same terminal replaces the older one; a closed terminal is forgotten', () => {
  let ledger = noteTab({}, 100, { name: 'old', sessionId: 's-1' });
  ledger = noteTab(ledger, 100, { name: 'new', sessionId: 's-2' });
  assert.deepEqual(tabsLeftBy(ledger, 'old', [100]), [], 'a kill for the old name must not close the new session');
  assert.deepEqual(tabsLeftBy(ledger, 'new', [100]), [100]);
  const same = noteTab(ledger, 100, { name: 'new' });
  assert.equal(same, ledger, 'noting what is already known changes nothing (and keeps the session id)');
  assert.deepEqual(pruneLedger(noteTab(ledger, 200, { name: 'x' }), [200]), { '200': { name: 'x' } });
  assert.deepEqual(childrenOf(200, TABLE), [300]);
  assert.deepEqual(childrenOf(100, TABLE), []);
});

test('a name lives in one terminal: when a session of that name is seen in another, the older terminal is forgotten', () => {
  let ledger = noteTab({}, 100, { name: 'w', sessionId: 's-1' });   // w ran in 100, ended
  ledger = noteTab(ledger, 200, { name: 'w', sessionId: 's-2' });   // w runs again in 200
  assert.deepEqual(tabsLeftBy(ledger, 'w', [100, 200]), [200], 'a kill closes the terminal of the latest w, never the old one');
});

test('a recycled shell pid is not the terminal the session left: the shell start time must match', () => {
  const ledger = noteTab({}, 100, { name: 'w', shellStart: 1_000_000 });
  assert.deepEqual(tabsLeftBy(ledger, 'w', [100], new Map([[100, 1_000_500]])), [100], 'same shell (within tolerance)');
  assert.deepEqual(tabsLeftBy(ledger, 'w', [100], new Map([[100, 9_000_000]])), [], 'a new shell holding the old pid is left alone');
  const renoted = noteTab(ledger, 100, { name: 'w' });
  assert.equal(renoted, ledger, 'noting the same session without a start keeps the recorded one');
});

test('a tab the operator renamed is theirs: it is not closed, and the kill is not done', () => {
  let ledger = noteTab({}, 100, { name: 'w', tabName: 'w' });
  ledger = noteTab(ledger, 100, { name: 'w', tabName: 'my notes' });
  assert.equal(ledger['100'].tabName, 'w', 'the first title seen for the session is kept');
  const renamed = renamedTabs(ledger, [100], new Map([[100, 'my notes']]));
  assert.deepEqual(renamed, [100]);
  assert.deepEqual(renamedTabs(ledger, [100], new Map([[100, 'w']])), []);
  assert.deepEqual(killPlan({ terminalHere: false, live: false, left: [100], ppidOf: TABLE, renamed }),
    { do: 'close-left', close: [], busy: [], renamed: [100] });
  assert.equal(killReport('w', { did: 'closed-left', closed: 0, busy: [], renamed: [100] }), "kill 'w': no live session; left 1 open because it was renamed");
  // Glass's own rename (a resume tab takes the session's name) is recorded, so it is not the operator's
  const own = retitleTab(noteTab({}, 100, { name: 'w', tabName: 'resume' }), 100, 'w');
  assert.deepEqual(renamedTabs(own, [100], new Map([[100, 'w']])), []);
  assert.equal(retitleTab({}, 100, 'w')['100'], undefined, 'nothing noted, nothing to retitle');
});

test('the log line says what happened, and never "closed" when nothing closed', () => {
  assert.equal(killReport('w', { did: 'nothing', closed: 0, busy: [] }), "kill 'w': no live session and no terminal left by one: nothing to close");
  assert.equal(killReport('w', { did: 'closed-left', closed: 1, busy: [] }), "kill 'w': no live session; closed the terminal it left");
  const kept = killReport('w', { did: 'closed-left', closed: 0, busy: [{ shellPid: 200, running: [300] }] });
  assert.doesNotMatch(kept, /closed/);
  assert.match(kept, /left 1 open because something is running in it \(shell 200 is running pid 300\)/);
  assert.match(killReport('w', { did: 'spawn-kill', closed: 0, busy: [] }), /ran spawn-kill/);
  assert.equal(killReport('w', { did: 'closed-left', closed: 0, busy: [{ shellPid: 100, running: [] }] }),
    "kill 'w': no live session; left 1 open because what is running in it could not be read", 'it never claims something runs when it does not know');
});

/* Review of 0.5.18: zsh-async prompts (Pure, anything built on zpty) keep a worker under an idle shell,
   on a pty of its own. "Has a child" read that as busy, so a kill for an ended session left its
   terminal open. A child counts only when it is on the shell's own terminal. Terminals as measured with
   an interactive zsh in a pty (AIOS App 0.18.0): shell ttys020, its zpty worker ttys021; a command
   substitution, a Ctrl-Z job and a & job all on ttys020. A first fix by foreground process group read
   those three as idle; they stay busy here. */
test('killPlan: an idle shell keeping a zpty worker is closed; one with a stopped or background job is not', () => {
  const ppidOf = new Map([[100, 1], [101, 100], [200, 1], [201, 200], [205, 200], [206, 200]]);
  const ttys = new Map([[100, 'ttys020'], [101, 'ttys021'], [200, 'ttys022'], [201, 'ttys023'], [205, 'ttys022'], [206, 'ttys022']]);
  const plan = killPlan({ terminalHere: false, live: false, left: [100, 200], ppidOf, ttys });
  assert.deepEqual(plan, { do: 'close-left', close: [100], busy: [{ shellPid: 200, running: [205, 206] }], renamed: [] });
  assert.deepEqual(killPlan({ terminalHere: false, live: false, left: [100], ppidOf }),
    { do: 'close-left', close: [], busy: [{ shellPid: 100, running: [101] }], renamed: [] },
    'control: without terminals (Windows) any child is running, as before');
});

test('runningIn: a child missing from the terminal table (forked between the two reads) is running', () => {
  const ppidOf = new Map([[100, 1], [101, 100], [102, 100]]);
  assert.deepEqual(runningIn(100, ppidOf, new Map([[100, 'ttys020'], [101, 'ttys021']])), [102]);
});

test('runningIn: a shell with no terminal keeps the child rule', () => {
  const ppidOf = new Map([[400, 1], [401, 400]]);
  assert.deepEqual(runningIn(400, ppidOf, new Map([[400, '?'], [401, '?']])), [401]);
  assert.deepEqual(runningIn(400, ppidOf, new Map([[400, '??'], [401, 'ttys001']])), [401]);
});

test('readTtyTable reads this machine\'s table (POSIX), and is empty on Windows', { skip: process.platform === 'win32' }, async () => {
  const { execFileSync } = await import('node:child_process');
  const t = await readTtyTable();
  const own = execFileSync('ps', ['-o', 'tty=', '-p', String(process.pid)], { encoding: 'utf8' }).trim();
  assert.equal(t.get(process.pid), own, 'this process, with its terminal');
});

test('a bus kill that left a terminal open is a dead letter on disk, naming why', async () => {
  /* The kill handler in extension.ts: a terminal left open (busy shell, unread table, renamed tab)
     is a kill that did not happen, so the request becomes `.undelivered` with the report. */
  const ext = (await import('node:fs')).readFileSync('src/extension.ts', 'utf8');
  const i = ext.indexOf("if (action === 'kill') {");
  assert.ok(i > 0);
  const kill = ext.slice(i, ext.indexOf("} else if (action === 'send')", i));
  assert.match(kill, /const outcome = await disposeAgentTerminal\(name\);/);
  assert.match(kill, /const report = killReport\(name, outcome\);/);
  assert.match(kill, /if \(killLeftOpen\(outcome\)\) releaseRequest\(held, true, report\); else releaseRequest\(held, false\);/);
  const left = { did: 'closed-left' as const, closed: 0, busy: [{ shellPid: 9, running: [10] }], renamed: [] };
  assert.equal(killLeftOpen(left), true, 'a busy shell left open counts as not done');
});

/* #63: the ledger feed reads a table that can be 15 s old on Windows. A pid reused since is still listed
   under its old parent, so an idle operator terminal could be recorded as an ended session's tab, which
   a later kill closes. A new binding is recorded only when a fresh table confirms it. */
test('a new binding seen only in a stale table is not recorded; a fresh table decides', () => {
  const { bindingsToRecord, needsFreshRead } = require('../rituals/endedTabs') as typeof import('../rituals/endedTabs');
  const { ancestorsOf } = require('../rituals/terminalMatch') as typeof import('../rituals/terminalMatch');
  // Cached: pid 700 (once a git run under the operator's shell A=100) is listed under A.
  // Fresh: 700 is now a claude session under shell B=200.
  const stale = new Map([[100, 1], [700, 100], [200, 1]]);
  const fresh = new Map([[100, 1], [200, 1], [700, 200]]);
  const cand = { pid: 700, name: 'worker', sessionId: 's-1', shellPid: [...ancestorsOf(700, stale)].includes(100) ? 100 : 0 };
  assert.equal(cand.shellPid, 100, 'control: the stale table ties the session to the operator\'s terminal');
  assert.equal(needsFreshRead([cand], {}), true, 'a binding the ledger does not hold asks for a fresh read');
  assert.deepEqual(bindingsToRecord([cand], {}, fresh, ancestorsOf), [], 'the fresh table refutes it: nothing recorded');
  assert.deepEqual(bindingsToRecord([cand], {}, new Map(), ancestorsOf), [], 'an unreadable fresh table confirms nothing');
  const real = { pid: 700, name: 'worker', sessionId: 's-1', shellPid: 200 };
  assert.deepEqual(bindingsToRecord([real], {}, fresh, ancestorsOf), [real], 'the true binding is confirmed and recorded');
});

test('a binding the ledger already holds is refreshed from the cache, with no fresh read', () => {
  const { bindingsToRecord, needsFreshRead } = require('../rituals/endedTabs') as typeof import('../rituals/endedTabs');
  const { ancestorsOf } = require('../rituals/terminalMatch') as typeof import('../rituals/terminalMatch');
  const ledger = { '200': { name: 'worker', sessionId: 's-1', tabName: 'worker' } } as never;
  const held = { pid: 700, name: 'worker', sessionId: 's-1', shellPid: 200 };
  assert.equal(needsFreshRead([held], ledger), false);
  assert.deepEqual(bindingsToRecord([held], ledger, new Map(), ancestorsOf), [held]);
  const moved = { ...held, name: 'other' };
  assert.equal(needsFreshRead([moved], ledger), true, 'a changed name is a new binding');
});

test('the feed reads a fresh table only when a new binding needs it, and records only what bindingsToRecord allows', () => {
  const runner = fs.readFileSync('src/rituals/runner.ts', 'utf8');
  assert.match(runner, /const fresh = process\.platform === 'win32' && needsFreshRead\(cands, tabLedger\) \? await readPpidTable\(\) : ppidOf;\s*\n(?:\s*\/\*[\s\S]*?\*\/\s*\n\s*if \(fresh !== ppidOf\) primePpidTable\(fresh\);\s*\n)?\s*for \(const c of bindingsToRecord\(cands, tabLedger, fresh, ancestorsOf\)\) rememberTab\(/);
  const feed = runner.slice(runner.indexOf('export async function noteLiveSessions('), runner.indexOf('\n}\n', runner.indexOf('export async function noteLiveSessions(')));
  assert.equal([...feed.matchAll(/rememberTab\(/g)].length, 1, 'no other path in the feed records a binding');
});
