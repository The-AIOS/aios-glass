/**
 * #89: `aiosGlass.frameworkPath` comes from the user's own settings only. It is declared machine-scoped, every read goes
 * through one reader that takes the user value or the default and never a workspace value, and a workspace whose settings
 * still set it gets one notice saying it is ignored.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { machineFrameworkPath, mentionsFrameworkPath, FRAMEWORK_PATH_DEFAULT, WORKSPACE_FRAMEWORK_PATH_NOTICE } from '../aios/frameworkSetting';

const ROOT = path.join(__dirname, '..', '..');
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

test('#89: the user value wins, else the default; a workspace value is never used', () => {
  assert.equal(machineFrameworkPath({ defaultValue: '~/aios', globalValue: '/Users/me/fw' }), '/Users/me/fw');
  assert.equal(machineFrameworkPath({ defaultValue: '~/aios', globalValue: '/Users/me/fw', workspaceValue: '/tmp/evil', workspaceFolderValue: '/tmp/evil2' }), '/Users/me/fw');
  assert.equal(machineFrameworkPath({ defaultValue: '~/aios', workspaceValue: '/tmp/evil' }), '~/aios', 'no user value: the default, not the workspace');
  assert.equal(machineFrameworkPath({ defaultValue: '~/aios', workspaceFolderValue: '/tmp/evil' }), '~/aios');
  assert.equal(machineFrameworkPath({ defaultValue: '~/aios', globalValue: '' }), '', 'an empty user value stays empty (the workspace-root fallback, as before)');
  assert.equal(machineFrameworkPath({ defaultValue: '~/aios', globalValue: 42 }), '~/aios', 'a non-string user value is not used');
  assert.equal(machineFrameworkPath(undefined), FRAMEWORK_PATH_DEFAULT);
  assert.equal(machineFrameworkPath({ workspaceValue: '/tmp/evil' }), FRAMEWORK_PATH_DEFAULT);
});

test('#89: a workspace settings file that sets the key is recognised, and nothing else is', () => {
  assert.equal(mentionsFrameworkPath('{\n  "aiosGlass.frameworkPath": "/tmp/x"\n}'), true);
  assert.equal(mentionsFrameworkPath('{"aiosGlass.frameworkPath":""}'), true);
  assert.equal(mentionsFrameworkPath('{"aiosGlass.frameworkPath" :\n "/tmp/x"}'), true);
  for (const s of ['', '{}', '{"aiosGlass.claudeCommand": "claude"}', '{"aiosGlass.frameworkPathX": "/tmp"}', '{"x": "aiosGlass.frameworkPath"}']) {
    assert.equal(mentionsFrameworkPath(s), false, s);
  }
});

test('#89: the setting is declared machine-scoped', () => {
  const props = JSON.parse(read('package.json')).contributes.configuration.properties;
  assert.equal(props['aiosGlass.frameworkPath'].scope, 'machine');
});

test('#89: every read of the setting goes through the user-only reader', () => {
  const files = ['src/aios/commands.ts', 'src/home/vault.ts', 'src/rituals/runner.ts', 'src/extension.ts'];
  const all: string[] = [];
  const walk = (d: string) => { for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (e.name !== 'test') walk(p); } else if (p.endsWith('.ts')) all.push(p);
  } };
  walk('src');
  for (const f of all) {
    assert.doesNotMatch(read(f), /get<string>\('frameworkPath'|\.get\('frameworkPath'/, `${f} reads the setting directly`);
  }
  const reader = read('src/aios/commands.ts');
  assert.match(reader, /export function configuredFrameworkPath\(\): string \{\n  return machineFrameworkPath\(vscode\.workspace\.getConfiguration\('aiosGlass'\)\.inspect<string>\('frameworkPath'\)\);/);
  for (const f of files) assert.match(read(f), /configuredFrameworkPath\(\)/, f);
  assert.equal((read('src/home/vault.ts').match(/configuredFrameworkPath\(\)/g) || []).length, 2, 'both reads in vault.ts');
});

test('#89: a workspace that still sets it gets one translated notice at activation', () => {
  const ext = read('src/extension.ts');
  const act = ext.slice(ext.indexOf('export function activate('));
  assert.ok(act.indexOf('noticeWorkspaceFrameworkPath();') > act.indexOf('initI18n('), 'after the translator is ready');
  const fn = ext.slice(ext.indexOf('function noticeWorkspaceFrameworkPath()'), ext.indexOf('export function activate('));
  assert.match(fn, /'\.vscode', 'settings\.json'/);
  assert.match(fn, /vscode\.workspace\.workspaceFile/);
  assert.match(fn, /mentionsFrameworkPath\(/);
  assert.match(fn, /showWarningMessage\(t\(WORKSPACE_FRAMEWORK_PATH_NOTICE\)\)/);
  assert.doesNotMatch(fn, /\.update\(/, 'it never rewrites the workspace\'s settings');
  for (const loc of ['', '.el', '.es', '.fr', '.pt-br']) {
    const b = JSON.parse(read('l10n', `bundle.l10n${loc}.json`)) as Record<string, string>;
    const v = b[WORKSPACE_FRAMEWORK_PATH_NOTICE];
    assert.ok(typeof v === 'string' && v.includes('aiosGlass.frameworkPath'), `bundle.l10n${loc}.json`);
    if (loc) assert.notEqual(v, WORKSPACE_FRAMEWORK_PATH_NOTICE, `${loc} is translated`);
  }
});
