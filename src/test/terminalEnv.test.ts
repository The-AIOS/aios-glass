/**
 * aios-glass#70: no terminal Glass opens is a child of the Claude session the editor was started from.
 *
 * The sweep reads EVERY `createTerminal(` in src/, so a fifth terminal added later without the env fails here,
 * not on an operator's machine. A list of the known call sites is what let three of the four go uncovered.
 */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { INHERITED_SESSION_VARS, plainTerminalEnv, sessionTerminalEnv } from '../core/terminalEnv';

const SRC = path.join(__dirname, '..', '..', 'src');
function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'test' ? [] : walk(p);
    return p.endsWith('.ts') ? [p] : [];
  });
}

/** Each `createTerminal(` call in src/ (comments aside), with its argument text up to the matching paren. */
function calls(): Array<{ where: string; args: string }> {
  const out: Array<{ where: string; args: string }> = [];
  for (const file of walk(SRC)) {
    const src = fs.readFileSync(file, 'utf8');
    const re = /\bcreateTerminal\(/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src))) {
      const before = src.slice(src.lastIndexOf('\n', m.index) + 1, m.index);
      if (/^\s*(\/\/|\*|\/\*)/.test(before) || /\/\//.test(before)) continue;   // a comment about it, not a call
      let depth = 1, i = m.index + m[0].length;
      for (; i < src.length && depth > 0; i++) { if (src[i] === '(') depth++; else if (src[i] === ')') depth--; }
      out.push({ where: `${path.relative(SRC, file).split(path.sep).join('/')}:${src.slice(0, m.index).split('\n').length}`, args: src.slice(m.index + m[0].length, i - 1) });
    }
  }
  return out;
}

test('the inherited session marker and agent name are removed (null removes a variable from a terminal)', () => {
  assert.deepEqual([...INHERITED_SESSION_VARS], ['CLAUDE_CODE_CHILD_SESSION', 'CLAUDE_AGENT_NAME']);
  for (const env of [plainTerminalEnv(), sessionTerminalEnv('pwsh')]) {
    for (const k of INHERITED_SESSION_VARS) assert.equal(env[k], null, k);
  }
});

test('nothing is set about saving a session: the operator\'s own value, if any, is left alone (#74)', () => {
  for (const env of [plainTerminalEnv(), sessionTerminalEnv('posix')]) assert.deepEqual(Object.keys(env).filter((k) => /PERSIST/.test(k)), []);
});

test('only a session terminal is marked as one Glass types into; a plain terminal keeps the operator\'s shell unmarked', () => {
  assert.equal(sessionTerminalEnv('pwsh').AIOS_GLASS_TERM, '1');
  assert.equal(sessionTerminalEnv('pwsh').AIOS_GLASS_DIALECT, 'pwsh', 'aios-glass#62: the session terminal records its dialect');
  assert.equal('AIOS_GLASS_TERM' in plainTerminalEnv(), false, 'aios-glass#62: the marker means Glass knows the dialect');
});

test('EVERY createTerminal in src/ passes the env, and they are the four known terminals', () => {
  const found = calls();
  const where = found.map((c) => c.where.replace(/:\d+$/, '')).sort();
  assert.deepEqual(where, ['extension.ts', 'files/filesView.ts', 'home/homePanel.ts', 'rituals/runner.ts'],
    'a new terminal is welcome; add it here once it passes the env below');
  for (const c of found) {
    assert.match(c.args, /\benv:\s*(plainTerminalEnv\(\)|sessionTerminalEnv\(sh\.dialect\))/, `${c.where} opens a terminal that inherits the editor's session`);
  }
  const runner = found.find((c) => c.where.startsWith('rituals/runner.ts'))!;
  assert.match(runner.args, /env:\s*sessionTerminalEnv\(sh\.dialect\)/, 'the session terminal keeps its marker');
});
