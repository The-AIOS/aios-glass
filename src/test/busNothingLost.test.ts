/** #266 in Glass: nothing a sender writes to a busy session is lost. The decisions are the shared package's (the App runs
 *  the same functions); this pins how Glass's fulfiller uses them, and that Glass writes the shared inbox README. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import { buildInboxReadme } from '@the-aios/surface-core/inboxReadme';

const ext = fs.readFileSync('src/extension.ts', 'utf8');

test('Glass lists replaces and batchable for every held send, from the request itself', () => {
  assert.match(ext, /replaces: normalizeVerbQ\(b\.action\) === 'send' && typeof b\.replaces === 'string' \? b\.replaces : undefined,/);
  assert.match(ext, /bytes: typeof b\.prompt === 'string' \? Buffer\.byteLength\(b\.prompt, 'utf8'\) : 0,/);
  assert.match(ext, /batchable: normalizeVerbQ\(b\.action\) === 'send' && typeof b\.prompt === 'string' && !!b\.prompt && !\/\^\\s\*\\\/\/\.test\(b\.prompt\),/);
  assert.match(ext, /myReplaces = isSend && typeof b\.replaces === 'string' && [^\n]*\? b\.replaces : undefined;/, 'a file name ending .json, from the request itself');
  assert.match(ext, /if \(myReplaces && !replaced\.length && !replaceRefusalLogged\)/, 'a replace that names nothing it may replace is said, once');
  assert.match(ext, /const turn = queueTurn\(me\(\), heldSends\(\)\);/);
  assert.match(ext, /const replaced = supersedes\(me\(\), heldSends\(\)\);\s*for \(const old of replaced\) \{/, 'only a send naming the file retires it (the shared supersedes decides)');
});

test('the batch is taken once, before the first type, recorded in the carrier, then archived, and its text is what is typed', () => {
  const go = ext.indexOf('batch = takeBatch(heldPath, batchKeys);');
  assert.match(ext, /for \(const r of batchRetires\(heldNow\.filter\(\(h\) => batchKeys\.includes\(h\.key\)\), heldNow\)\) \{\s*archiveSuperseded\(path\.join\(spawnInboxDir, r\.old\.key\), r\.by\);/, 'the carrier retires what a carried part replaces, before it takes the batch');
  const typed = ext.indexOf('const needleFor = safeNeedle(text);', go);
  assert.ok(go > 0 && typed > go, 'taken before the needle is taken and before anything is typed');
  assert.match(ext.slice(go, typed), /const combined = batchText\(\[\{ text: prompt, waitedMs: now - myQueuedAt, from: sendFrom \},[\s\S]*?\], batchMarker\(\)\);/, 'framed with a marker for this merge');
  assert.match(ext.slice(go, typed), /if \(batchDelivery\(batch\.length \+ 1, combined\) !== 'payload'\)/, 'a merge goes by payload file');
  assert.match(ext.slice(go, typed), /const spilled = spillIfLong\(name, combined\);/, 'a long batch is spilled like any long prompt');
  assert.match(ext.slice(go, typed), /if \(batchText_\) text = batchText_;/, 'verification looks for the batch as typed');
  const take = ext.slice(ext.indexOf('const takeBatch = ('), ext.indexOf('const archiveSuperseded = ('));
  const rec = take.indexOf('mine._batch = parts.map(');
  const arch = take.indexOf('batchedName(p.key)');
  const unlink = take.indexOf('fs.unlinkSync(path.join(spawnInboxDir, p.key));');
  assert.ok(rec > 0 && arch > rec && unlink > arch, 'recorded in the carrier first, archived next, removed last');
  assert.match(take, /\} catch \{ return \[\]; \}   \/\/ cannot record them/);
});

test('both archives are written owner-only, and a replaced one names itself', () => {
  assert.match(ext, /supersededBody\(readJson\(held\) \?\? \{\}, by \?\? lastSupersededBy, MY_SURFACE, Date\.now\(\), writtenName\(path\.basename\(held\)\)\), null, 2\) \+ '\\n', \{ mode: ARCHIVE_MODE \}\);/);
  assert.match(ext, /batchedBody\(p\.body, path\.basename\(held\), MY_SURFACE, Date\.now\(\)\), null, 2\) \+ '\\n', \{ mode: ARCHIVE_MODE \}\);/);
});

test('Glass writes the shared inbox README, decided by the shared rule', () => {
  assert.match(ext, /const readme = buildInboxReadme\(\{ surface: 'glass', version, claudeDir: cc \}\);/);
  assert.match(ext, /if \(shouldWriteReadme\(existing, readme, \{ surface: 'glass', version, claudeDir: cc \}\)\) \{ fs\.writeFileSync\(readmePath, readme, 'utf8'\); \}/);
  assert.doesNotMatch(ext, /const readme = \[/, 'no inline copy of the text is left');
  assert.match(buildInboxReadme({ surface: 'glass', version: '0.6.0' }), /\*\*In order, nothing lost\.\*\*/);
});
