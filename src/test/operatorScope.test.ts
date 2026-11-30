/* Glass lists the same sessions as the App: the operator's (isOperatorSession) AND in scope
   (agents/sessionScope, the App's core/sessionScope copied unchanged). The-AIOS/aios-app#226. */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import { operatorSessions, sessionScopeChoice, type RunningAgent, type SessionScopeChoice } from '../agents/running';
import type { SessionScope } from '../agents/sessionScope';

const s = (name: string, cwd: string, extra: Partial<RunningAgent> = {}): RunningAgent => ({
  pid: 1, name, status: 'idle', sessionId: `id-${name}`, cwd, spawned: true, startedAt: 0, updatedAt: 0,
  version: '', kind: 'interactive', entrypoint: 'cli', ...extra,
} as RunningAgent);

const scope: SessionScope = {
  paneSessionIds: new Set(['id-in-a-tab']), primaries: new Set(['jarvis']), busNames: new Set(['worker']),
  roots: ['/Users/op/aios', '/Users/op/code/project'], caseInsensitive: false,
};

test('a session outside every root, not in a tab of this window, not primary and never messaged is not listed', () => {
  const all = [s('probe', '/Users/op/code/x')];
  assert.deepEqual(operatorSessions(all, scope).map((a) => a.name), []);
});

test('any one reason puts a session in: a tab of this window, a primary, the bus, or a root', () => {
  const all = [
    s('in-a-tab', '/Users/op/code/x'),
    s('Jarvis', '/tmp'),
    s('worker', '/elsewhere'),
    s('framework', '/Users/op/aios/vault'),
    s('project', '/Users/op/code/project'),
    s('neighbour', '/Users/op/code/project-two'),
  ];
  assert.deepEqual(operatorSessions(all, scope).map((a) => a.name), ['in-a-tab', 'Jarvis', 'worker', 'framework', 'project']);
});

test('headless and background sessions stay out whatever the scope; no scope keeps the old rule', () => {
  const all = [s('bg', '/Users/op/aios', { kind: 'bg' }), s('sdk', '/Users/op/aios', { entrypoint: 'sdk-py' }), s('x', '/anywhere')];
  assert.deepEqual(operatorSessions(all, scope).map((a) => a.name), []);
  assert.deepEqual(operatorSessions(all).map((a) => a.name), ['x']);
});

/* The scope is a choice, `aiosGlass.sessionScope`: 'all' keeps every session users had (the default),
   'app' applies the App's rule above. Off by default, so no session that used to show disappears unasked. */
test("the setting: 'all' (the default) lists every session as before; 'app' applies the App's scope", () => {
  assert.equal(sessionScopeChoice(undefined), 'all', 'unset: what users had');
  assert.equal(sessionScopeChoice('all'), 'all');
  assert.equal(sessionScopeChoice('app'), 'app');
  assert.equal(sessionScopeChoice('everything'), 'all', 'an unknown value never hides a session');
  const all = [s('probe', '/Users/op/code/x'), s('project', '/Users/op/code/project')];
  const listed = (choice: SessionScopeChoice) => operatorSessions(all, choice === 'app' ? scope : undefined).map((a) => a.name);
  assert.deepEqual(listed('all'), ['probe', 'project']);
  assert.deepEqual(listed('app'), ['project']);
});

test("the scope source applies the scope only when the setting says 'app'; the setting defaults to 'all'", () => {
  const root = path.join(__dirname, '..', '..');
  const src = fs.readFileSync(path.join(root, 'src', 'agents', 'operatorScope.ts'), 'utf8');
  assert.match(src.slice(src.indexOf('export function initOperatorScope')), /sessionScope\(\) === 'app'\s*\?\s*buildScope\(all\)/, 'the scope is built only for app');
  const prop = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).contributes.configuration.properties['aiosGlass.sessionScope'];
  assert.deepEqual(prop.enum, ['all', 'app']);
  assert.equal(prop.default, 'all');
  assert.match(fs.readFileSync(path.join(root, 'src', 'home', 'configMenu.ts'), 'utf8'), /id: 'sessionscope'/, 'the choice is in the cog menu');
});
