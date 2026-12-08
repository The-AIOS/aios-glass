/**
 * aios-glass#72: runInSession's line for a new session (bus/launchCmd sessionLine). Text the terminal's shell would
 * split or expand goes by file, the way a spawn, a resume and Ask AIOS do; a fixed slash command is typed as before.
 */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { sessionLine } from '../bus/launchCmd';
import { quoteFor, type TypedShell } from '../core/spawnShell';

function recorder() {
  const files: Array<[string, string]> = [];
  const write = (name: string, content: string) => { files.push([name, content]); return `/run/h1/${name}`; };
  return { files, write };
}
/* Today's line, as runInSession spelled it before this change. */
const before = (bin: string, n: string | undefined, text: string, shell: TypedShell) =>
  `${bin} ${n && /^[a-z0-9][a-z0-9-]*$/.test(n) ? `--name ${n} ` : ''}${quoteFor(text, shell)}`;

test('a fixed slash command is typed exactly as before, and nothing is written', () => {
  for (const [shell, platform] of [['posix', 'darwin'], ['posix', 'win32'], ['powershell', 'win32']] as const) {
    for (const [n, slash] of [['today', '/aios:today'], ['close-day', '/aios:close-day'], [undefined, '/aios:update'], ['Bad Name', '/aios:today']] as const) {
      const r = recorder();
      assert.equal(sessionLine('claude', n, slash, shell, platform, r.write), before('claude', n, slash, shell), `${shell} ${platform} ${slash}`);
      assert.deepEqual(r.files, [], 'no file');
    }
  }
});

test('Git Bash on Windows: a line cmd.exe would act on goes by file, never inline', () => {
  for (const text of ['/aios:ingest 100% sure', 'Use the x skill. say "hi"', 'a & b', 'a | b', 'a > b', 'a ^ b', 'wow!']) {
    const r = recorder();
    const line = sessionLine('claude', 'ingest', text, 'posix', 'win32', r.write);
    assert.deepEqual(r.files, [['aios-session-task-ingest.md', text]], text);
    assert.equal(line, `claude --add-dir '/run/h1' --name ingest 'Read /run/h1/aios-session-task-ingest.md and follow the instructions inside.'`, text);
    assert.ok(!line.includes(text), 'the text itself is not on the line');
  }
});

test('PowerShell: a double quote or a trailing backslash goes by file', () => {
  for (const text of ['Use the x skill. say "hi"', 'C:\\dir\\']) {
    const r = recorder();
    const line = sessionLine('claude', undefined, text, 'powershell', 'win32', r.write);
    assert.deepEqual(r.files, [['aios-session-task-run.md', text]], text);
    assert.match(line, /^claude --add-dir '\/run\/h1' 'Read \/run\/h1\/aios-session-task-run\.md and follow the instructions inside\.'$/);
  }
  const r = recorder();
  assert.equal(sessionLine('claude', 'x', '100% & more', 'powershell', 'win32', r.write), before('claude', 'x', '100% & more', 'powershell'), 'PowerShell passes % and & to a native program whole');
  assert.deepEqual(r.files, []);
});

test('macOS and Linux are unchanged: POSIX quoting carries every character', () => {
  const r = recorder();
  for (const text of ['say "hi" 100% & | > ^ !', 'C:\\dir\\']) {
    assert.equal(sessionLine('claude', 'x', text, 'posix', 'darwin', r.write), before('claude', 'x', text, 'posix'));
    assert.equal(sessionLine('claude', 'x', text, 'posix', 'linux', r.write), before('claude', 'x', text, 'posix'));
  }
  assert.deepEqual(r.files, []);
});

test('text that starts with - goes by file in every dialect, as a resume\'s prompt does; the line never ends on it', () => {
  for (const [shell, platform] of [['posix', 'darwin'], ['posix', 'linux'], ['posix', 'win32'], ['powershell', 'win32']] as const) {
    const r = recorder();
    const line = sessionLine('claude', 'x', '-p hi', shell, platform, r.write);
    assert.deepEqual(r.files, [['aios-session-task-x.md', '-p hi']], `${shell} ${platform}`);
    assert.match(line, /^claude --add-dir '\/run\/h1' --name x 'Read \/run\/h1\/aios-session-task-x\.md and follow the instructions inside\.'$/, `${shell} ${platform}`);
  }
  const r = recorder();
  assert.equal(sessionLine('claude', 'x', 'a - b', 'posix', 'darwin', r.write), before('claude', 'x', 'a - b', 'posix'), 'a dash inside the text is typed as before');
  assert.deepEqual(r.files, []);
});

test('a file that cannot be written safely stops the line: nothing is returned to type', () => {
  assert.throws(() => sessionLine('claude', 'x', 'a "b"', 'powershell', 'win32', () => { throw new Error('refused'); }), /refused/);
  const runner = fs.readFileSync('src/rituals/runner.ts', 'utf8');
  const body = /async function runInSession\(slash: string[\s\S]*?\n\}/.exec(runner)?.[0] ?? '';
  assert.match(body, /catch \(e\) \{[\s\S]*?nothing was started[\s\S]*?return;\n  \}\n  if \(await nameHeld\(line\)\) return;\n  target\.terminal\.sendText\(line\);/, 'a refusal returns before anything is typed');
});
