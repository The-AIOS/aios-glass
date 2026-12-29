/** #113: the panels' fonts are in the extension. No panel asks another computer for one. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';

const ROOT = path.join(__dirname, '..', '..');
const read = (...f: string[]) => fs.readFileSync(path.join(ROOT, ...f), 'utf8');
const FONTS = path.join(ROOT, 'media', 'fonts');

test('the pages load nothing from outside, and their policy would not let them', () => {
  for (const [page, panel] of [['home.html', ['src', 'home', 'homePanel.ts']], ['files.html', ['src', 'files', 'filesView.ts']]] as const) {
    const html = read('media', page), src = read(...panel), csp = /const csp = `([^`]*)`/.exec(src)?.[1] ?? '';
    assert.deepEqual([...html.matchAll(/(?:href|src)="([^"]*)"/g)].map((m) => m[1]).filter((u) => !/^(\{\{\w+\}\}|#.*)$/.test(u)), [], page);
    assert.match(html, /<link rel="stylesheet" href="\{\{FONTS_URI\}\}" \/>/, page);
    assert.match(src, /\{\{FONTS_URI\}\}\/g, webview\.asWebviewUri\(vscode\.Uri\.joinPath\(media, 'fonts', 'fonts\.css'\)\)/, page);
    assert.match(csp, /^default-src 'none'; .*font-src \$\{webview\.cspSource\};/, page);
    assert.doesNotMatch(csp, /https?:/, `${page}: no address in the policy`);
  }
  for (const f of ['home.css', 'files.css', 'fonts/fonts.css']) assert.doesNotMatch(read('media', ...f.split('/')), /https?:\/\/|@import/, f);
});

test('every font file is there, named once, and comes with its licence', () => {
  const css = read('media', 'fonts', 'fonts.css'), named = [...css.matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1]).sort();
  assert.deepEqual(named, fs.readdirSync(FONTS).filter((f) => f.endsWith('.woff2')).sort());
  for (const f of named) assert.equal(fs.readFileSync(path.join(FONTS, f)).subarray(0, 4).toString('latin1'), 'wOF2', f);
  for (const [family, letters, licence] of [['Inter', ['41', '3B1', '431', '1EA0'], 'Inter'], ['JetBrains Mono', ['41', '3B1', '431', '1EA0'], 'JetBrainsMono']] as const) {
    const ranges = [...css.matchAll(/font-family: "([^"]+)".*?unicode-range: ([^;]+);/g)].filter((m) => m[1] === family).flatMap((m) => m[2].split(',').map((r) => r.trim().replace('U+', '').split('-').map((x) => parseInt(x, 16))));
    for (const l of letters) { const c = parseInt(l, 16); assert.ok(ranges.some(([a, b = a]) => c >= a && c <= b), `${family}: U+${l}`); }
    assert.match(read('media', 'fonts', `${licence}-LICENSE.txt`), /^Copyright 2020 The (Inter|JetBrains Mono) Project Authors[\s\S]*SIL OPEN FONT LICENSE Version 1\.1/);
    for (const page of ['home.css', 'files.css']) assert.ok(read('media', page).includes(`"${family}",`), `${page} asks for ${family} by that name`);
  }
});
