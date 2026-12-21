/* The default-model picker offers exactly what the AIOS App's offers: its ladder, plus the extra
   models Claude Code lists for the account, plus the model set now (The-AIOS/aios-app#226). */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { modelOptionsFrom } from '../home/modelOptions';
const MODEL_LADDER_SHA = '0163748cd64d69d5';   // core/modelLadder.ts, byte-identical with the AIOS App's

const values = (o: { value: string }[]) => o.map((x) => x.value);

test("with no framework answer (the first menu), the App's own list, the frontier fallback first, then the clear option", () => {
  assert.deepEqual(values(modelOptionsFrom(undefined, '')), [
    'claude-fable-5-2', 'claude-opus-5-6[1m]', 'claude-opus-5-6', 'claude-sonnet-5-6[1m]', 'claude-sonnet-5-6',
    'claude-haiku-5-5', 'claude-fable-5-1', 'claude-opus-5-5[1m]', 'claude-opus-5-5', 'claude-sonnet-5-5[1m]', 'claude-sonnet-5-5', 'claude-opus-5[1m]', 'claude-opus-5', 'claude-sonnet-5', 'claude-haiku-4-5-20251001', '',
  ]);
  assert.equal(modelOptionsFrom(undefined, '')[0].label, 'Fable 5.2');
});

test('with framework v0.8.27 (real resolve-tier output), Opus 5.6 and Sonnet 5.6 are current, 1M before plain, then the previous generations', async () => {
  const { frameworkLadder } = await import('../core/modelLadder');
  const fs = await import('node:fs');
  const fw = frameworkLadder(fs.readFileSync('src/test/fixtures/resolve-tier-list.v0.8.27.txt', 'utf8'), 'claude-opus-5-6[1m]');
  const o = modelOptionsFrom(undefined, '', fw);
  assert.deepEqual(values(o), ['claude-fable-5-2', 'claude-opus-5-6[1m]', 'claude-opus-5-6', 'claude-sonnet-5-6[1m]', 'claude-sonnet-5-6', 'claude-haiku-5-5',
    'claude-fable-5-1', 'claude-opus-5-5[1m]', 'claude-opus-5-5', 'claude-sonnet-5-5[1m]', 'claude-sonnet-5-5',
    'claude-opus-5[1m]', 'claude-opus-5', 'claude-sonnet-5', 'claude-haiku-4-5-20251001', '']);
  assert.deepEqual(o.slice(0, 6).map((m) => m.label),
    ['Fable 5.2', 'Opus 5.6 — 1M context', 'Opus 5.6', 'Sonnet 5.6 — 1M context', 'Sonnet 5.6', 'Haiku 5.5']);
});

test('with v0.8.21 to v0.8.26 (the same list), the 5.5 models stay current and 5.6 is still offered, after them', async () => {
  const { frameworkLadder } = await import('../core/modelLadder');
  const fs = await import('node:fs');
  const fw = frameworkLadder(fs.readFileSync('src/test/fixtures/resolve-tier-list.v0.8.21.txt', 'utf8'), 'claude-opus-5-5[1m]');
  const v = values(modelOptionsFrom(undefined, '', fw));
  assert.deepEqual(v.slice(0, 15), ['claude-fable-5-2', 'claude-opus-5-5[1m]', 'claude-opus-5-5', 'claude-sonnet-5-5[1m]', 'claude-sonnet-5-5',
    'claude-haiku-5-5', 'claude-opus-5-6[1m]', 'claude-opus-5-6', 'claude-sonnet-5-6[1m]', 'claude-sonnet-5-6',
    'claude-fable-5-1', 'claude-opus-5[1m]', 'claude-opus-5', 'claude-sonnet-5', 'claude-haiku-4-5-20251001'],
    'the ladder\'s rank: the current generation strongest first, 1M before plain, then the previous (as in the App)');
  assert.equal(v.filter((x) => x === 'claude-opus-5-5[1m]').length, 1, 'a model the framework names is not listed twice');
  assert.equal(v.at(-1), '', 'the clear option stays last');
});

test('core/modelLadder is the App\'s file, byte for byte (until the shared package carries it)', async () => {
  const fs = await import('node:fs');
  const crypto = await import('node:crypto');
  const sha = crypto.createHash('sha256').update(fs.readFileSync('src/core/modelLadder.ts')).digest('hex').slice(0, 16);
  assert.equal(sha, MODEL_LADDER_SHA, 'core/modelLadder.ts changed: make the same edit in the AIOS App and update MODEL_LADDER_SHA in both');
});

test('the extra models Claude Code caches for the account are added once, labelled as the App does', () => {
  const extra = [{ value: 'claude-opus-5-5', label: 'dup' }, { value: 'claude-new-6[1m]', label: 'New 6' }, { value: 'claude-x' }, { label: 'no value' }, 3];
  const o = modelOptionsFrom(extra, '');
  assert.equal(o.at(-1)?.value, '', 'the clear option stays last');
  assert.deepEqual(o.filter((m) => m.value === 'claude-opus-5-5').length, 1, 'a model already listed is not repeated');
  assert.deepEqual(o.find((m) => m.value === 'claude-new-6[1m]'), { label: 'New 6 — 1M context', value: 'claude-new-6[1m]' });
  assert.deepEqual(o.find((m) => m.value === 'claude-x'), { label: 'claude-x', value: 'claude-x' });
});

test('the model set now is shown even when no list carries it, after the lists, with its alias name when it is one', () => {
  assert.deepEqual(modelOptionsFrom(undefined, 'opus[1m]').at(-2), { label: 'Opus (latest) — 1M context', value: 'opus[1m]' });
  assert.deepEqual(modelOptionsFrom(undefined, 'claude-custom').at(-2), { label: 'claude-custom', value: 'claude-custom' });
  assert.deepEqual(modelOptionsFrom(undefined, 'claude-custom').at(-1), { label: 'Default (clear the override)', value: '' }, 'the clear option stays last');
  assert.equal(values(modelOptionsFrom(undefined, 'claude-opus-5-5')).filter((v) => v === 'claude-opus-5-5').length, 1);
});

test('a failed or unreadable refresh keeps the models already shown (core/modelLadder, as in the App)', async () => {
  const { ladderAfterRefresh } = await import('../core/modelLadder');
  const shown = [{ label: 'Fable 5.2', value: 'claude-fable-5-2' }];
  assert.deepEqual(ladderAfterRefresh(shown, null, null), shown);
  assert.deepEqual(ladderAfterRefresh(shown, 'garbage\n', null), shown);
  assert.deepEqual(ladderAfterRefresh(shown, 'frontier claude-fable-5-3\n', null).map((m) => m.value), ['claude-fable-5-3']);
});

test('the wiring: the menu asks the framework for its list and hands it to modelOptionsFrom; no failure empties it', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync('src/home/config.ts', 'utf8');
  const fn = src.slice(src.indexOf('export function modelOptions(): ModelOption[] {'), src.indexOf('let fwLadder'));
  assert.match(fn, /^export function modelOptions\(\): ModelOption\[\] \{\s*\n\s*refreshFrameworkLadder\(\);/, 'every menu open asks (cached five minutes)');
  assert.match(fn, /return modelOptionsFrom\(extra, currentModel\(\), fwLadder\.models\);/, 'and the framework\'s list is what the menu is built from');
  const refresh = src.slice(src.indexOf('function refreshFrameworkLadder('));
  assert.match(refresh, /run\(\['--list'\]\)[\s\S]{0,120}run\(\['--launch-model', 'judgment'\]\)/);
  assert.match(refresh, /models: ladderAfterRefresh\(fwLadder\.models, list, judgment\)/);
  assert.doesNotMatch(refresh.slice(0, refresh.indexOf('export const MODE_OPTIONS')), /models: \[\]/, 'no failure path empties the menu');
  assert.match(refresh, /if \(ladderBash === undefined\) ladderBash = resolveBash\(\);/);
});
