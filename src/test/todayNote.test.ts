/** The tasks agents can handle are today's (#101): never an older note's, and never a later one's. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { todaysNote } from '../tasks/todayNote';

test('only the note of the day counts, by the local date', () => {
  const cal = fs.mkdtempSync(path.join(os.tmpdir(), 'glass-cal-'));
  try {
    const put = (day: string) => { const p = path.join(cal, day.slice(0, 7), day + '.md'); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, ''); return p; };
    put('2026-12-31'); put('2027-01-02');
    const evening = new Date(2026, 11, 31, 23, 59), after = new Date(2027, 0, 1, 0, 1);
    assert.equal(todaysNote(cal, evening), path.join(cal, '2026-12', '2026-12-31.md'));
    assert.equal(todaysNote(cal, after), undefined, 'after midnight yesterday\'s note is not today\'s, and tomorrow\'s plan is not either');
    const today = put('2027-01-01');
    assert.equal(todaysNote(cal, after), today);
    fs.rmSync(today); fs.mkdirSync(today);
    assert.equal(todaysNote(cal, after), undefined, 'a folder of that name is no note');
    assert.equal(todaysNote(path.join(cal, 'none'), after), undefined);
  } finally { fs.rmSync(cal, { recursive: true, force: true }); }
});

test('the number, the list and the mark read that one note', () => {
  const src = fs.readFileSync('src/tasks/goWithAgents.ts', 'utf8');
  assert.equal((src.match(/const note = noteOfToday\(\);/g) || []).length, 2, 'the badge and the list');
  assert.equal((src.match(/readFileSync\(note, 'utf8'\)/g) || []).length, 3, 'the badge, the list, and the note again before marking');
  assert.match(src, /writeFileSync\(note, cur\)/);
  assert.doesNotMatch(src, /readdirSync/, 'nothing looks for another note');
});

test('what Glass says about it is about today\'s note, in the five languages', () => {
  const src = fs.readFileSync('src/tasks/goWithAgents.ts', 'utf8'), said = /if \(!note\) \{ void vscode\.window\.showInformationMessage\(t\('([^']+)'\)\); return; \}/.exec(src)?.[1] ?? '';
  assert.equal(said, 'AIOS Glass: there is no note for today yet. Planning your day writes it.');
  const today: Record<string, RegExp> = { en: /today's note/, es: /la nota de hoy/, 'pt-br': /a nota de hoje/, fr: /la note du jour/, el: /η σημερινή σημείωση/ };
  for (const [l, words] of Object.entries(today)) {
    assert.match(JSON.parse(fs.readFileSync(`media/i18n/strings.${l}.json`, 'utf8'))['daily.goWithAgents.title'], words, l);
    if (l !== 'en') assert.ok(JSON.parse(fs.readFileSync(`l10n/bundle.l10n.${l}.json`, 'utf8'))[said], l + ' has the message');
  }
  assert.ok(fs.readFileSync('media/home.html', 'utf8').includes(`title="${JSON.parse(fs.readFileSync('media/i18n/strings.en.json', 'utf8'))['daily.goWithAgents.title']}"`), 'the page before its words load');
});
