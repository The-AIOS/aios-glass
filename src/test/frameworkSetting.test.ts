/**
 * #89: `aiosGlass.frameworkPath` comes from the user's own settings only. It is declared machine-scoped, every read goes
 * through one reader that takes the user value or the default and never a workspace value, and a workspace whose settings
 * still set it gets one notice saying it is ignored.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  machineFrameworkPath, machineClaudeCommand, mentionsFrameworkPath, mentionsSetting, USER_ONLY_SETTINGS, FRAMEWORK_PATH_DEFAULT, CLAUDE_COMMAND_DEFAULT,
  WORKSPACE_FRAMEWORK_PATH_NOTICE, WORKSPACE_CLAUDE_COMMAND_NOTICE,
} from '../aios/frameworkSetting';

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

test('aiosGlass.claudeCommand: the user value wins, else the default; a workspace value is never used', () => {
  assert.equal(machineClaudeCommand({ defaultValue: 'claude', globalValue: '/opt/bin/claude' }), '/opt/bin/claude');
  assert.equal(machineClaudeCommand({ defaultValue: 'claude', globalValue: '/opt/bin/claude', workspaceValue: './x', workspaceFolderValue: './y' }), '/opt/bin/claude');
  assert.equal(machineClaudeCommand({ defaultValue: 'claude', workspaceValue: './x' }), 'claude', 'no user value: the default, not the workspace');
  assert.equal(machineClaudeCommand({ defaultValue: 'claude', workspaceFolderValue: './y' }), 'claude');
  assert.equal(machineClaudeCommand({ defaultValue: 'claude', globalValue: '' }), 'claude', 'an empty user value means the default, as before');
  assert.equal(machineClaudeCommand({ defaultValue: 'claude', globalValue: 7 }), 'claude');
  assert.equal(machineClaudeCommand(undefined), CLAUDE_COMMAND_DEFAULT);
  assert.equal(machineClaudeCommand({ workspaceValue: './x' }), CLAUDE_COMMAND_DEFAULT);
});

test('#89: both settings are declared machine-scoped', () => {
  const props = JSON.parse(read('package.json')).contributes.configuration.properties;
  assert.equal(props['aiosGlass.frameworkPath'].scope, 'machine');
  assert.equal(props['aiosGlass.claudeCommand'].scope, 'machine');
});

test('aiosGlass.claudeCommand is read only through the user-only reader', () => {
  const walk = (d: string, out: string[]) => { for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (e.name !== 'test') walk(p, out); } else if (p.endsWith('.ts')) out.push(p);
  } return out; };
  for (const f of walk('src', [])) assert.doesNotMatch(read(f), /get<string>\('claudeCommand'|\.get\('claudeCommand'/, `${f} reads the setting directly`);
  assert.match(read('src/rituals/runner.ts'), /return machineClaudeCommand\(vscode\.workspace\.getConfiguration\('aiosGlass'\)\.inspect<string>\('claudeCommand'\)\);/);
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

test('#89: a workspace that still sets either setting gets one translated notice for it at activation', () => {
  const ext = read('src/extension.ts');
  const act = ext.slice(ext.indexOf('export function activate('));
  assert.ok(act.indexOf('noticeWorkspaceUserOnlySettings();') > act.indexOf('initI18n('), 'after the translator is ready');
  const fn = ext.slice(ext.indexOf('function noticeWorkspaceUserOnlySettings()'), ext.indexOf('export function activate('));
  assert.match(fn, /'\.vscode', 'settings\.json'/);
  assert.match(fn, /vscode\.workspace\.workspaceFile/);
  assert.match(fn, /for \(const s of USER_ONLY_SETTINGS\) \{\n    if \(texts\.some\(\(x\) => mentionsSetting\(x, s\.key\)\)\) void vscode\.window\.showWarningMessage\(t\(s\.notice\)\);/);
  assert.doesNotMatch(fn, /\.update\(/, 'it never rewrites the workspace\'s settings');
  assert.deepEqual(USER_ONLY_SETTINGS.map((s) => s.key), ['aiosGlass.frameworkPath', 'aiosGlass.claudeCommand']);
  assert.deepEqual(USER_ONLY_SETTINGS.map((s) => s.notice), [WORKSPACE_FRAMEWORK_PATH_NOTICE, WORKSPACE_CLAUDE_COMMAND_NOTICE]);
  assert.equal(mentionsSetting('{"aiosGlass.claudeCommand": "x"}', 'aiosGlass.claudeCommand'), true);
  assert.equal(mentionsSetting('{"aiosGlass.claudeCommand": "x"}', 'aiosGlass.frameworkPath'), false);
  assert.equal(mentionsSetting('{"aiosGlassXclaudeCommand": "x"}', 'aiosGlass.claudeCommand'), false, 'the dot is literal');
  for (const s of USER_ONLY_SETTINGS) for (const loc of ['', '.el', '.es', '.fr', '.pt-br']) {
    const b = JSON.parse(read('l10n', `bundle.l10n${loc}.json`)) as Record<string, string>;
    const v = b[s.notice];
    assert.ok(typeof v === 'string' && v.includes(s.key), `bundle.l10n${loc}.json: ${s.key}`);
    if (loc) assert.notEqual(v, s.notice, `${loc} is translated`);
  }
});
