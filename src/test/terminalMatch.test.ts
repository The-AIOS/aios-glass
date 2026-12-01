import { test } from 'node:test';
import * as fs from 'node:fs';
import assert from 'node:assert/strict';
import { matchTerminal, parsePpidTable, parseWinPpidTable, type TerminalRef } from '../rituals/terminalMatch';

/* A process table: session 500 runs under shell 400, which the editor (300) started. */
const table = parsePpidTable(' 300     1\n 400   300\n  500   400\n 900 1\n');

test('the terminal whose shell is an ancestor of the session is the match, whatever its name', () => {
  const terms: TerminalRef[] = [{ name: 'zsh', shellPid: 900 }, { name: 'renamed-by-hand', shellPid: 400 }];
  assert.equal(matchTerminal(terms, 'ingest', 500, table), 1);
});

test('a terminal whose name CONTAINS the session name is not returned', () => {
  // `ingest` runs in another window; this window only has `ingest-notes`.
  const terms: TerminalRef[] = [{ name: 'ingest-notes', shellPid: 900 }];
  assert.equal(matchTerminal(terms, 'ingest', 7777, table), -1);
  assert.equal(matchTerminal(terms, 'ingest', undefined, table), -1);
});

test('with a process table and no ancestry, even an exact name is not a match', () => {
  const terms: TerminalRef[] = [{ name: 'ingest', shellPid: 900 }];
  assert.equal(matchTerminal(terms, 'ingest', 7777, table), -1);
  assert.equal(matchTerminal(terms, 'ingest', undefined, table), -1);
});

test('only when the process table could not be read, and only to REVEAL, does an EXACT name match, never a substring', () => {
  const none = new Map<number, number>();
  const terms: TerminalRef[] = [{ name: 'ingest-notes', shellPid: 900 }, { name: 'ingest', shellPid: 901 }];
  assert.equal(matchTerminal(terms, 'ingest', 500, none, true), 1);
  assert.equal(matchTerminal(terms.slice(0, 1), 'ingest', 500, none, true), -1);
  assert.equal(matchTerminal(terms.slice(0, 1), 'ingest', undefined, none, true), -1);
  /* To send, interrupt or kill: the same-named terminal may be an ended session's tab at a bare
     prompt, where a typed message runs as a command. No table, no match. */
  assert.equal(matchTerminal(terms, 'ingest', 500, none), -1);
});

test("typing into or closing a session's terminal reads the process table fresh; only revealing uses the cache", () => {
  const runner = fs.readFileSync('src/rituals/runner.ts', 'utf8');
  assert.match(runner, /const ppidOf = purpose === 'act' \? \(freshTable \?\? await readPpidTable\(\)\) : await ppidTable\(pid \? \[pid\] : \[\]\);/);
  assert.match(runner, /matchTerminal\(refs, name, pid, ppidOf, purpose === 'reveal'\)/);
  assert.match(runner, /purpose: 'act' \| 'locate' \| 'reveal' = 'act'/, 'acting is the default');
  /* The send loop's per-pass check types nothing ('locate': cached table, no name); "Close sessions"
     acts on every session with ONE fresh read, never one per session. */
  const ext = fs.readFileSync('src/extension.ts', 'utf8');
  assert.equal([...ext.matchAll(/findAgentTerminal\([^)]*'locate'\)/g)].length, 1);
  const closeAll = fs.readFileSync('src/tasks/closeAll.ts', 'utf8');
  assert.match(closeAll, /const fresh = agents\.length \? await readPpidTable\(\) : new Map<number, number>\(\);/);
  assert.match(closeAll, /findAgentTerminal\(a\.name, a\.pid, 'act', fresh\)/);
  /* Every caller that types or closes takes the default; only the two that only show pass 'reveal'. */
  const reveals = [...runner.matchAll(/findAgentTerminal\([^)]*'reveal'\)/g)].length;
  assert.equal(reveals, 2, 'nameHeld and revealAgentTerminal');
  for (const fn of ['sendToSession', 'interruptSessionTerminal', 'disposeAgentTerminal', 'closeSessionInTerminal', 'runInPrimarySession']) {
    const i = runner.indexOf(`export async function ${fn}(`);
    assert.ok(i > 0, fn);
    const body = runner.slice(i, runner.indexOf('\n}\n', i));
    assert.doesNotMatch(body, /'reveal'/, `${fn} acts on the terminal`);
  }
});

test('the Windows process table parses to the same pid → ppid map', () => {
  const out = '300,1\r\n400,300\r\n500,400\r\n\r\nnot a row\r\n';
  assert.deepEqual([...parseWinPpidTable(out)], [[300, 1], [400, 300], [500, 400]]);
  assert.equal(parseWinPpidTable('').size, 0);
});
