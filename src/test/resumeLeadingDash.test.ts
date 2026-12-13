/**
 * A resume prompt that starts with a dash goes by file, however short. Inline it is `claude`'s prompt
 * argument, and claude parses an argument that starts with `-` as an option: `claude --resume <id>
 * '--version'` prints the version and exits (Claude Code 2.1.337), and `--permission-mode=…` would set
 * that mode. The read-the-file line can never start with one.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import { resumeCmd } from '../bus/launchCmd';

test('launchResumeSession sends a prompt that starts with a dash by file', () => {
  const src = fs.readFileSync('src/rituals/runner.ts', 'utf8');
  const fn = src.slice(src.indexOf('export async function launchResumeSession'));
  const body = fn.slice(0, fn.indexOf('\n}\n'));
  assert.match(body, /if \(text && \(.*\|\| text\.startsWith\('-'\) \|\|.*\) \{/, 'the file condition covers a leading dash');
});

test('what that builds: the prompt word is the read-the-file line, never the prompt', () => {
  const file = '/x/.aios/run/handoff-0123456789abcdef/aios-resume-task-worker.md';
  const cmd = resumeCmd('claude', 'abc-123', [], `Read ${file} and follow the instructions inside.`, file, 'posix');
  assert.doesNotMatch(cmd, / '-/, 'no quoted word starts with a dash');
  assert.match(cmd, /'Read \/x\/\.aios\/run\/handoff-0123456789abcdef\/aios-resume-task-worker\.md and follow the instructions inside\.'$/);
  /* and the inline form it replaces, for contrast: the dash-led prompt is the last argument */
  assert.match(resumeCmd('claude', 'abc-123', [], '--version', undefined, 'posix'), / '--version'$/);
});
