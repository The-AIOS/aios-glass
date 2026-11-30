/**
 * A task or prompt holding a control character is never typed into a terminal (core/busPayload
 * CONTROL_CHAR, shared with the AIOS App): a line editor acts on such a character as a key. Spawn and
 * resume move such a task to a file; a send delivers a pointer to a payload file.
 */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { hasControlChar, needsPointer } from '../core/busPayload';

test('spawn and resume move a task with a control character to a file', () => {
  const runner = fs.readFileSync('src/rituals/runner.ts', 'utf8');
  assert.match(runner, /if \(taskText && \(hasControlChar\(taskText\) \|\| taskText\.length > 240\)\) \{/, 'spawn');
  assert.match(runner, /if \(text && \(hasControlChar\(text\) \|\| text\.length > 240\)\) \{/, 'resume');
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
