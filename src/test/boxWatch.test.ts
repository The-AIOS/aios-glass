/** The screen Glass draws for itself from a terminal's output, and what it reads there (aios-app#433). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import { sendGate } from '../core/sendGate';

const Module = require('module') as { _load(r: string, p: unknown, m: boolean): unknown };
const load = Module._load;
Module._load = function (this: unknown, r: string, p: unknown, m: boolean) { return r === 'vscode' ? { window: { createOutputChannel: () => ({ appendLine: () => { /* */ } }) }, workspace: {} } : load.call(this, r, p, m); } as typeof Module._load;
const { ScreenReader, startsSession } = require('../bus/boxWatch') as typeof import('../bus/boxWatch');
const { Terminal } = require('@xterm/headless');
Module._load = load;

const RULE = '─'.repeat(100);
const draw = (box: string): string => `\x1b[2J\x1b[H⏺ ok\r\n\r\n${RULE}\r\n${box}\r\n${RULE}\r\n  ⏵⏵ auto mode on`;

test('the box is read from the output: a draft, a grey suggestion, an empty box, and output that comes in pieces', async () => {
  let now = 1000;
  const r = new ScreenReader(Terminal, () => now);
  assert.equal((await r.look()).state, 'unknown', 'nothing drawn yet');
  r.write(draw('❯ half a prompt'));
  assert.deepEqual(await r.look(), { state: 'text', text: 'half a prompt', changedAt: 1000 });
  now = 9000;
  const again = draw('❯ half a prompt');
  for (const piece of [again.slice(0, 7), again.slice(7, 130), again.slice(130)]) r.write(piece);
  assert.equal((await r.look()).changedAt, 1000, 'redrawn, not changed');
  r.write(draw('❯ \x1b[2mrun the tests\x1b[0m'));
  assert.deepEqual(await r.look(), { state: 'empty', text: '', changedAt: 9000 });
  r.write('\x1b[2J\x1b[H Do you want to proceed?\r\n ❯ 1. Yes');
  assert.equal((await r.look()).state, 'unknown', 'a dialog in its place');
  r.dispose();
});

test('a wide terminal and a long text: what Claude Code wrapped reads as one text', async () => {
  const r = new ScreenReader(Terminal);
  const words = Array.from({ length: 200 }, (_, i) => `w${i}`), rows: string[] = [];
  for (let i = 0; i < words.length; i += 10) rows.push((i ? '  ' : '❯ ') + words.slice(i, i + 10).join(' '));
  r.write(draw(rows.join('\r\n')));
  assert.equal((await r.look()).text, words.join(' '));
  r.dispose();
});

test('a small terminal: Claude Code draws a part of a tall text, and that part is read', async () => {
  const r = new ScreenReader(Terminal);
  r.write(`\x1b[2J\x1b[H⏺ ok\r\n─── ↑ 15 more ${'─'.repeat(20)} lead ─\r\n  w141 w142\r\n  w143 END\r\n${'─'.repeat(44)}`);
  const seen = await r.look();
  assert.deepEqual([seen.state, seen.text, seen.cut], ['text', 'w141 w142 w143 END', true]);
  r.dispose();
});

test('a small terminal that shows only blank lines of a tall text: the message waits, for as long as it takes', async () => {
  const up = `─── ↑ 15 more ${'─'.repeat(30)}`, down = `─── ↓ 6 more ${'─'.repeat(30)}`, line = '─'.repeat(44), hour = 60 * 60_000;
  for (const [name, top, box, bottom, does] of [['its start', line, '❯ \r\n  ', down, 'hold'], ['its end', up, '  \r\n  ', line, 'hold'], ['its middle', up, '  \r\n  ', down, 'hold'], ['control: an empty box', line, '❯ ', line, 'type']] as const) {
    const r = new ScreenReader(Terminal, () => 1000);
    r.write(`\x1b[2J\x1b[H⏺ ok\r\n${top}\r\n${box}\r\n${bottom}`);
    const look = await r.look();
    r.dispose();
    for (const present of [true, false]) assert.equal(sendGate({ look, typed: undefined, present, holdSince: 1000, now: 1000 + hour }).do, does, name);
  }
});

test('which commands start a session', () => {
  for (const c of ['claude', 'claude --name lead', 'AIOS=1 claude "/aios:today"', '/usr/local/bin/claude', 'spawn lead "x"', "& 'C:\\Users\\a\\claude.exe' --name x", 'claude.cmd', 'cd ~/aios && claude']) assert.equal(startsSession(c, 'claude'), true, c);
  for (const c of ['ls ~/.claude', 'cat claude.md', 'npm run build', 'respawn x', '']) assert.equal(startsSession(c, 'claude'), false, c);
  assert.equal(startsSession('my-claude-wrapper --name x', 'my-claude-wrapper'), true, 'the command set in the settings');
});

test('xterm is loaded with the first session, never when Glass starts, and its licence travels with it', () => {
  const src = fs.readFileSync('src/bus/boxWatch.ts', 'utf8');
  assert.doesNotMatch(src, /^import .*@xterm/m);
  assert.doesNotMatch(src, /onData|onBinary/, 'its answers to screen queries never reach the real terminal');
  assert.match(src, /scrollback: 0,/);
  assert.equal(JSON.parse(fs.readFileSync('package.json', 'utf8')).dependencies['@xterm/headless'], '6.0.0', 'an exact version');
  assert.match(fs.readFileSync('NOTICE', 'utf8'), /The xterm\.js authors[\s\S]*Permission is hereby granted, free of charge/);
});
