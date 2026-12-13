/**
 * A task or prompt holding a control character is never typed into a terminal (core/busPayload
 * CONTROL_CHAR, shared with the AIOS App): a line editor acts on such a character as a key. Spawn and
 * resume move such a task to a file; a send delivers a pointer to a payload file.
 */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { hasControlChar, needsPointer } from '@the-aios/surface-core/busPayload';

test('spawn and resume move a task with a control character to a file', () => {
  const runner = fs.readFileSync('src/rituals/runner.ts', 'utf8');
  assert.match(runner, /if \(taskText && \(hasControlChar\(taskText\) \|\| taskText\.length > 240 \|\| splitsAsNativeArg\(taskText, typedShell\(\), process\.platform\)\)\) \{/, 'spawn');
  assert.match(runner, /if \(text && \(hasControlChar\(text\) \|\| text\.length > 240 \|\| text\.startsWith\('-'\) \|\| splitsAsNativeArg\(text, typedShell\(\), process\.platform\)\)\) \{/, 'resume (a leading dash too: resumeLeadingDash.test)');
  assert.doesNotMatch(runner, /\/\[\\r\\n\]\/\.test\(/, 'no narrower check is left');
});

test('a send with a control character is delivered as a pointer (spillIfLong takes the shared rule)', () => {
  const runner = fs.readFileSync('src/rituals/runner.ts', 'utf8');
  assert.match(runner, /export function spillIfLong\(name: string, text: string\): \{ text: string; failed: boolean \} \{\s*if \(!needsPointer\(text\)\) return \{ text, failed: false \};/);
  assert.match(runner, /const payload = spillIfLong\(name, text\);/, 'sendToSession spills first');
  for (const t of ['hello\u0015touch /tmp/x\r', 'a\u001b[2Jb', 'a\u0003b', 'a\u009bb', 'two\nlines']) assert.ok(needsPointer(t), JSON.stringify(t));
  for (const t of ['don’t worry', "O'Brien", 'café — ☕']) { assert.equal(needsPointer(t), false, t); assert.equal(hasControlChar(t), false, t); }
});

test('a session or agent name is quoted on every line that types it (spawn, spawn-kill)', () => {
  /* The name can come from a daily-note link ("Go with agents") or from the registry, where a
     session can rename itself to anything: it is never typed bare. */
  const runner = fs.readFileSync('src/rituals/runner.ts', 'utf8');
  assert.match(runner, /runNew\(`spawn \$\{flag\}\$\{shellQuote\(name\)\}/);
  assert.equal([...runner.matchAll(/runNew\(`spawn-kill \$\{shellQuote\(name\)\}`/g)].length, 2);
  assert.doesNotMatch(runner, /`spawn(-kill)? \$\{(flag\}\$\{)?name\}/, 'no bare name left');
});

test('nothing Glass types into a terminal carries a control character; names must have the wrapper\'s shape', () => {
  /* Quoting does not help against a control character: the line editor acts on it as a key. Measured
     in zsh and bash with a daily-note link [[w\u0015…\rz]]: quoted, it still ran. */
  const runner = fs.readFileSync('src/rituals/runner.ts', 'utf8');
  const body = (sig: string) => { const i = runner.indexOf(sig); assert.ok(i >= 0, sig); return runner.slice(i, i + 400); };
  assert.match(body('function runNew(cmdline: string'), /\{\n  if \(untypable\(cmdline, 'the command line'\)\) return false;/);
  assert.match(body('async function runInSession(slash: string'), /\{\n  if \(untypable\(slash, 'the command'\)\) return;/);
  assert.match(body('export async function runInPrimarySession(slash: string)'), /\{\n  if \(untypable\(slash, 'the command'\)\) return;/);
  assert.match(body('export async function runInActiveClaude(slash: string)'), /\{\n  if \(untypable\(slash, 'the command'\)\) return;/);
  assert.match(body('export async function launchSpawn(name: string'), /if \(!WORKER_NAME\.test\(name\)\) \{/);
  assert.match(body('export async function launchPrimary(name: string)'), /if \(!\/\^\[A-Za-z0-9\._-\]\+\$\/\.test\(name\)\) \{/);
  assert.match(runner, /const WORKER_NAME = \/\^\[A-Za-z0-9_\]\[A-Za-z0-9_-\]\*\$\/;/);
  /* askAios: its line is launchCmd's askCmd, which quotes the name and the prompt for the terminal (aios-glass#62). */
  assert.match(runner, /runNew\(askCmd\(claudeBin\(\), name, inline, taskFile, shell\)/, 'askAios quotes its name');
  assert.match(fs.readFileSync('src/bus/launchCmd.ts', 'utf8'), /--name \$\{quoteFor\(name, shell\)\} \$\{quoteFor\(prompt, shell\)\}/);
  const WORKER_NAME = new RegExp(/const WORKER_NAME = \/(.*?)\/;/.exec(runner)![1]);   // the rule as written in runner.ts
  for (const bad of ['w\u0015touch x\rz', 'x$(id)', 'a b', 'a;b', '', '-x', '--help']) assert.equal(WORKER_NAME.test(bad), false, JSON.stringify(bad));
  for (const ok of ['aios-app', 'content_writer', 'Lawyer2']) assert.ok(WORKER_NAME.test(ok), ok);
});

test('"Go with agents" stamps only the lines that launched; a bus spawn refused before typing is a dead letter', () => {
  const go = fs.readFileSync('src/tasks/goWithAgents.ts', 'utf8');
  assert.match(go, /if \(await launchSpawn\(s\.agents\[0\], s\.task\)\) launched\.add\(p\);/);
  assert.match(go, /if \(await launchCommandInNewSession\(s\.command, s\.arg, s\.task\)\) launched\.add\(p\);/);
  assert.match(go, /for \(const p of picks\) \{\n      if \(!launched\.has\(p\)\) continue;/);
  const ext = fs.readFileSync('src/extension.ts', 'utf8');
  assert.equal([...ext.matchAll(/if \(started\) releaseRequest\(held, false\); else releaseRequest\(held, true, /g)].length, 2);
  const files = fs.readFileSync('src/files/filesView.ts', 'utf8');
  assert.match(files, /if \(hasControlChar\(msg\.path\)\) \{[^\n]*return; \}[^\n]*\n\s*const t = vscode\.window\.activeTerminal;/, 'a path holding a control character is never typed');
});

/* aios-security's re-review: the guard itself must be run by a test, not only its call sites. */
test('refuseTyping (the check behind untypable) refuses every C0 and C1 character and DEL, and says so', async () => {
  const { refuseTyping } = await import('../core/typeGuard');
  const said: string[] = [];
  const say = (line: string, notice: string) => { said.push(line); said.push(notice); };
  for (let c = 0; c <= 0x9f; c++) {
    if (c > 0x1f && c < 0x7f) continue;
    assert.equal(refuseTyping(`spawn 'w${String.fromCharCode(c)}z'`, 'the command line', say), true, `U+${c.toString(16).padStart(4, '0')}`);
  }
  assert.equal(said.length, 2 * (32 + 33), 'every refusal is logged and shown');
  said.length = 0;
  for (const ok of ["spawn 'good-agent' 'don’t'", '/aios:today', "claude --name 'O''Brien'"]) assert.equal(refuseTyping(ok, 'x', say), false, ok);
  assert.deepEqual(said, [], 'a clean line is typed, and nothing is said');
  const runner = fs.readFileSync('src/rituals/runner.ts', 'utf8');
  assert.match(runner, /const untypable = \(text: string, what: string\): boolean =>\s*refuseTyping\(text, what, /, 'untypable is only refuseTyping with the log and the notice');
});
