/**
 * The Files view on Windows (#105): search, Git colours, showing the open file, and a folder's new sort order, each run from the
 * view's own code over Windows and macOS paths.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { isUnder } from '../files/sort';

const view = fs.readFileSync('media/files.js', 'utf8').replace(/\r\n/g, '\n');
/** From `start` to the first line that is exactly `end`. */
function part(start: string, end: string): string {
  const i = view.indexOf(start), j = view.indexOf('\n' + end + '\n', i);
  assert.ok(i >= 0 && j > i, start);
  return view.slice(i, j + end.length + 1);
}
const rules = view.slice(view.indexOf('const isWin ='), view.indexOf('// effective sort for a dir'));
const run = <T>(code: string, names: string, ...args: unknown[]): T => new Function(...names.split(' '), rules + code)(...args) as T;

/** The same small tree as each system writes it. `seen`: how VS Code spells an open file there. */
const systems = [
  { name: 'Windows', root: 'C:\\Users\\ana\\vault', p: (...x: string[]) => ['C:\\Users\\ana\\vault', ...x].join('\\'), seen: (p: string) => p.replace(/^C/, 'c') },
  { name: 'macOS', root: '/Users/ana/vault', p: (...x: string[]) => ['/Users/ana/vault', ...x].join('/'), seen: (p: string) => p },
];

function row(path: string, dir: boolean) {
  const on = new Set<string>(dir ? ['dir'] : []), kids: { cls: string }[] = [];
  return { dataset: { path }, on, kids, classList: { add: (c: string) => on.add(c), remove: (...c: string[]) => c.forEach((x) => on.delete(x)), contains: (c: string) => on.has(c), toggle: (c: string, yes: boolean) => (yes ? on.add(c) : on.delete(c)) },
    querySelector: () => { const i = kids.length - 1; return i < 0 ? null : { remove: () => kids.splice(i, 1) }; }, append: (k: { cls: string }) => kids.push(k), scrollIntoView: () => undefined };
}

for (const s of systems) {
  test(`${s.name}: search matches names only, and keeps the folders above a match`, () => {
    const rows = [[[], true], [['plans'], true], [['plans', 'deep'], true], [['plans', 'deep', 'trip.md'], false], [['trips'], true], [['trips', 'list.md'], false], [['plan'], true]].map(([x, d]) => row(s.p(...x as string[]), d as boolean));
    run<() => void>(part('function applyFilter()', '  }') + '\nreturn applyFilter;', 'explorerEl filterQ', { querySelectorAll: () => rows }, 'trip.')();
    assert.deepEqual(rows.filter((r) => !r.on.has('fhide')).map((r) => r.dataset.path), [s.p(), s.p('plans'), s.p('plans', 'deep'), s.p('plans', 'deep', 'trip.md')]);
    run<() => void>(part('function applyFilter()', '  }') + '\nreturn applyFilter;', 'explorerEl filterQ', { querySelectorAll: () => rows }, 'trips')();
    assert.deepEqual(rows.filter((r) => !r.on.has('fhide')).map((r) => r.dataset.path), [s.p(), s.p('trips')], 'a file does not match by its folder');
  });

  test(`${s.name}: a changed file and its folder get their colour, and rows of another place stay as they are`, () => {
    const file = row(s.p('a', 'n.md'), false), dir = row(s.p('a'), true), beside = row(s.root + '-old', true);
    beside.on.add('gM');
    run<(f: object, d: string[], r: string[]) => void>(part('function applyGit(', '  }') + '\nreturn applyGit;', 'explorerEl el', { querySelectorAll: () => [file, dir, beside] }, (_: string, cls: string) => ({ cls }))({ [s.p('a', 'n.md')]: 'U' }, [s.p('a')], [s.root]);
    assert.deepEqual([[...file.on], [...dir.on], [...beside.on]], [['gU'], ['dir', 'gM'], ['dir', 'gM']]);
  });

  test(`${s.name}: the open file is shown, with its folders opened from the top`, async () => {
    const opened: string[] = [], selected: string[] = [], open = (k: string) => [k, async () => { opened.push(k); }] as [string, () => Promise<void>];
    const file = row(s.p('a', 'b', 'n.md'), false);
    const reveal = run<(p: string) => Promise<void>>(part('async function revealPath(', '  }') + '\nreturn revealPath;', 'places ensureExpand findRow select',
      [{ id: 'workspace', path: s.root + '-old' }, { id: 'vault', path: s.root }], new Map([open('group:AIOS'), open('sect:VAULT'), open(s.p('a')), open(s.p('a', 'b'))]), (p: string) => (p === file.dataset.path ? file : null), (r: ReturnType<typeof row>) => selected.push(r.dataset.path));
    await reveal(s.seen(s.p('a', 'b', 'n.md')));
    assert.deepEqual(opened, ['group:AIOS', 'sect:VAULT', s.p('a'), s.p('a', 'b')]);
    assert.deepEqual(selected, [file.dataset.path]);
    opened.length = 0; await reveal(s.root); assert.deepEqual(opened, ['group:AIOS', 'sect:VAULT'], 'the place itself');
    opened.length = 0; await reveal(s.root + 'x'); assert.deepEqual(opened, [], 'outside every place');
  });

  test(`${s.name}: a folder's new order redraws its open subfolders, and only those`, () => {
    const line = view.split('\n').find((l) => l.includes('void relistFolder(d); }') && l.includes('isUnder')) ?? '', again: string[] = [];
    run(line, 'dirContainers root relistFolder', new Map([s.root, s.p('a'), s.p('a', 'b'), s.p('ab')].map((k) => [k, 1])), s.p('a'), (d: string) => again.push(d));
    assert.deepEqual(again, [s.p('a'), s.p('a', 'b')]);
  });

  test(`${s.name}: the parent of a row, and how deep it is`, () => {
    const [parent, deep] = run<[(p: string) => string, (p: string) => number]>('return [parentOf, (p) => partsOf(p).length];', 'none');
    assert.equal(parent(s.p('a', 'b')), s.p('a'));
    assert.equal(deep(s.p('a', 'b')) - deep(s.p()), 2);
  });
}

test('a name with a backslash in it is one name on macOS, and the view and the extension agree on what is inside a folder', () => {
  const [inView, name] = run<[(c: string, p: string) => boolean, (p: string) => string]>('return [isUnder, nameOf];', 'none');
  assert.equal(name('/a/b\\c'), 'b\\c');
  for (const [c, p, want] of [['/a\\b', '/a', false], ['/a/b', '/a', true], ['c:\\a\\b', 'C:\\a', true], ['C:\\ab', 'C:\\a', false], ['C:\\A\\b', 'C:\\a', false], ['\\\\pc\\s\\x', '\\\\pc\\s', true], ['D:\\a', 'C:\\a', false]] as [string, string, boolean][]) {
    assert.equal(inView(c, p), want, c + ' in ' + p); assert.equal(isUnder(c, p), want, c + ' in ' + p + ', the extension');
  }
});

test('nothing else in the view cuts or compares a path', () => {
  const rest = view.replace(rules, 'none');
  assert.doesNotMatch(rest, /(['"`])\/\1/, 'a lone slash');
  const host = fs.readFileSync('src/files/filesView.ts', 'utf8').replace(/\r\n/g, '\n');
  assert.match(host, /real = smallDrive\(real\);/); assert.match(host, /root = smallDrive\(root\);\n\s*return real === root \|\| real\.startsWith\(root \+ path\.sep\);/, 'the check of what may be read: only the drive letter\'s case is ignored');
});
