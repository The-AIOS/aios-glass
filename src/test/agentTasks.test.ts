/** The daily note's `## Agents can handle` section in Glass: the shared package reads it, with the framework's own cases. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as ts from 'typescript';
import { parseAgentSection, stampAgentLine } from '@the-aios/surface-core/agentTasks';

interface Case { case: string; note: string[]; expect: { count: number; suggestions: { task: string; agents: string[]; command?: string; arg?: string }[] } }
const { cases } = JSON.parse(fs.readFileSync(require.resolve('@the-aios/surface-core/cases/agents-can-handle.cases.json'), 'utf8')) as { cases: Case[] };

test('Glass reads the section as the framework says, in every one of its cases', () => {
  assert.ok(cases.length >= 46);
  for (const c of cases) {
    const got = parseAgentSection(c.note.join('\n')).map(({ raw: _raw, ...rest }) => rest);
    assert.deepEqual(got, c.expect.suggestions, c.case);
    assert.equal(got.length, c.expect.count, c.case);
  }
});

const go = fs.readFileSync('src/tasks/goWithAgents.ts', 'utf8');

test('the badge, the list and the mark use that one reader', () => {
  assert.match(go, /import \{ parseAgentSection, stampAgentLine \} from '@the-aios\/surface-core\/agentTasks';/);
  assert.equal((go.match(/parseAgentSection\(/g) || []).length, 2, 'the badge and the list');
  assert.ok(!fs.existsSync('src/tasks/agentParse.ts'), 'Glass keeps no reader of its own');
});

test('the mark goes on the lines that started, in the section only, and the rest of the note stays as it is', () => {
  const line = '- 🤖 Draft the deck _(→ agent: [[deck-builder]])_', other = '- 🤖 Ingest the talk _(→ command: `/aios:ingest`)_';
  const note = ['## Today', line, '', '## Agents can handle', line, other, ''].join('\r\n');
  const i = go.indexOf('for (const p of picks) {\n      if (!launched.has(p)) continue;'), j = go.indexOf('fs.writeFileSync(note, cur)', i);
  assert.ok(i > 0 && j > i);
  const picks = [{ s: { raw: line } }, { s: { raw: other } }];
  const mark = new Function('picks', 'launched', 'cur', 'stampAgentLine', ts.transpileModule(go.slice(i, j), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText + '\nreturn cur;') as (...a: unknown[]) => string;
  const after = mark(picks, new Set([picks[0]]), note, stampAgentLine);
  assert.deepEqual(after.split('\r\n'), ['## Today', line, '', '## Agents can handle', line + ' 🚀', other, '']);
  assert.equal(mark(picks, new Set([picks[0]]), after, stampAgentLine), after, 'never twice');
});
