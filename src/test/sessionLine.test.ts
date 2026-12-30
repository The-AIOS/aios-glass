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

test('PowerShell: a double quote, a percent sign or a trailing backslash goes by file', () => {
  for (const text of ['Use the x skill. say "hi"', '100% sure', 'C:\\dir\\']) {
    const r = recorder();
    const line = sessionLine('claude', undefined, text, 'powershell', 'win32', r.write);
    assert.deepEqual(r.files, [['aios-session-task-run.md', text]], text);
    assert.match(line, /^claude --add-dir '\/run\/h1' 'Read \/run\/h1\/aios-session-task-run\.md and follow the instructions inside\.'$/);
  }
  const r = recorder();
  assert.equal(sessionLine('claude', 'x', 'this & more', 'powershell', 'win32', r.write), before('claude', 'x', 'this & more', 'powershell'), 'PowerShell quotes a text with a space, so & reaches the program whole');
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

test('a command with an argument from the note: by file when the shell would split it or it is long, else typed as before', () => {
  const start = (text: string, shell: TypedShell, platform: NodeJS.Platform) => { const r = recorder(); return { line: sessionLine('claude', 'ingest', text, shell, platform, r.write, 240), files: r.files }; };
  const byFile = `claude --add-dir '/run/h1' --name ingest 'Read /run/h1/aios-session-task-ingest.md and follow the instructions inside.'`;
  for (const text of ['/aios:ingest a" --other "b', '/aios:ingest "my file.pdf"', '/aios:ingest C:\\my notes\\']) {
    assert.deepEqual(start(text, 'powershell', 'win32'), { line: byFile, files: [['aios-session-task-ingest.md', text]] }, text);
    assert.deepEqual(start(text, 'posix', 'darwin'), { line: before('claude', 'ingest', text, 'posix'), files: [] }, `macOS: ${text}`);
  }
  for (const [shell, platform] of [['posix', 'darwin'], ['powershell', 'win32']] as const) {
    const url = '/aios:ingest https://example.com/a?b=1&c=2';
    assert.deepEqual(start(url, shell, platform), { line: before('claude', 'ingest', url, shell), files: [] }, 'an address is typed as before');
    assert.equal(start('/aios:ingest ' + 'x'.repeat(227), shell, platform).files.length, 0, '240 characters');
    assert.deepEqual(start('/aios:ingest ' + 'x'.repeat(228), shell, platform).line, byFile, '241');
  }
  const runner = fs.readFileSync('src/rituals/runner.ts', 'utf8');
  const body = /export async function launchCommandInNewSession\([\s\S]*?\n\}/.exec(runner)?.[0] ?? '';
  assert.match(body, /line = sessionLine\(claudeBin\(\), name \|\| undefined, slash, typedShell\(\), process\.platform, writeHandoffFile, 240\);/);
  assert.match(body, /catch \(e\) \{[\s\S]*?nothing was started[\s\S]*?return false;\n  \}\n  return runNew\(line, /, 'a file that could not be written: nothing is typed, and the line stays in the list');
});
