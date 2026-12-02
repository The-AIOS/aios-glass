/* The Windows process table is read at most every 15 s and shared by everything that walks it:
   the AIOS App froze on one CIM scan per poll (its #131). The rule is tested with a counting reader
   and a hand-driven clock, so it runs on every platform. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { cachedPpidTable, invalidatePpidTable, primePpidTable, WIN_TABLE_MS, WIN_RESCAN_MS } from '../agents/ppidTable';

const reader = (table: () => Map<number, number>) => {
  let reads = 0;
  return { reads: () => reads, read: async (): Promise<Map<number, number>> => { reads++; return table(); } };
};

test('two reads inside the TTL hit the process table once; after the TTL it is read again', async () => {
  invalidatePpidTable();
  let t = 0;
  const now = () => t;
  const r = reader(() => new Map([[500, 400], [400, 300]]));
  const first = await cachedPpidTable([500], r.read, now);
  t += 3000;                                      // the next 3-second feed
  const second = await cachedPpidTable([500], r.read, now);
  assert.equal(r.reads(), 1, 'the second read inside 15 s reuses the table');
  assert.equal(second, first, 'the same table, not a copy');
  await Promise.all([cachedPpidTable([500], r.read, now), cachedPpidTable([500], r.read, now)]);
  assert.equal(r.reads(), 1, 'concurrent readers share one scan, never overlapped');
  t += WIN_TABLE_MS;
  await cachedPpidTable([500], r.read, now);
  assert.equal(r.reads(), 2, 'past the TTL the table is read once more');
  invalidatePpidTable();
});

test('a pid the caller lists but the table lacks forces a rescan after 2 s, not before', async () => {
  invalidatePpidTable();
  let t = 0;
  const now = () => t;
  const r = reader(() => new Map([[500, 400]]));
  await cachedPpidTable([500], r.read, now);
  t += WIN_RESCAN_MS - 500;
  await cachedPpidTable([600], r.read, now);
  assert.equal(r.reads(), 1, 'inside 2 s the table is reused even for a session it lacks');
  t += 1000;
  await cachedPpidTable([600], r.read, now);
  assert.equal(r.reads(), 2, 'a session missing from the table is looked for again after 2 s');
  t += 1000;
  await cachedPpidTable([500], r.read, now);
  assert.equal(r.reads(), 2, 'a session the table holds does not rescan');
  invalidatePpidTable();
});

test('a kill or a terminal close invalidates: the next read scans; a failing scan backs off 2, 4, 8 s', async () => {
  invalidatePpidTable();
  let t = 0;
  const now = () => t;
  const r = reader(() => new Map([[500, 400]]));
  await cachedPpidTable([], r.read, now);
  invalidatePpidTable();                          // what a kill and onDidCloseTerminal do
  await cachedPpidTable([], r.read, now);
  assert.equal(r.reads(), 2, 'invalidated: read again at once');
  invalidatePpidTable();
  const failing = reader(() => new Map());        // an empty table is a failed read
  await cachedPpidTable([], failing.read, now);
  t += 2500; await cachedPpidTable([], failing.read, now);
  assert.equal(failing.reads(), 2, 'retried after 2 s');
  t += 2500; await cachedPpidTable([], failing.read, now);
  assert.equal(failing.reads(), 2, 'then it waits 4 s');
  t += 2000; await cachedPpidTable([], failing.read, now);
  assert.equal(failing.reads(), 3, 'retried after 4 s');
  invalidatePpidTable();
});

test('every walk of the process tree reads it through agents/ppidTable; the kill reads fresh and invalidates', () => {
  const runner = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'rituals', 'runner.ts'), 'utf8');
  assert.doesNotMatch(runner, /execFile\('powershell\.exe'/, 'no second Windows reader');
  assert.doesNotMatch(runner, /getPpidMap/, 'the local reader is gone');
  assert.match(runner, /const ppidOf = await ppidTable\(agents\.map\(\(a\) => a\.pid\)\);/, 'the feed lists the live sessions, so one it lacks is rescanned sooner');
  assert.match(runner, /left\.length \? await Promise\.all\(\[readPpidTable\(\), readTtyTable\(\)\]\)/, 'the busy-shell check before a close is never a cached read (the table and the terminals, both fresh)');
  assert.match(runner, /t\.dispose\(\); invalidatePpidTable\(\);/, 'a kill invalidates');
  assert.match(runner, /const prune = \(\): void => \{ invalidatePpidTable\(\);/, 'a terminal close invalidates');
});

test('a table read fresh to confirm a binding becomes the cached one: the next ticks reuse it, no scan per tick', async () => {
  invalidatePpidTable();
  let t = 0;
  const now = () => t;
  const stale = reader(() => new Map([[700, 111]]));              // the cached table still shows the reused pid's old parent
  await cachedPpidTable([700], stale.read, now);
  const fresh = new Map([[700, 222], [222, 1]]);                   // the fresh read refutes the binding
  t += 3000;
  primePpidTable(fresh, now);
  for (let i = 0; i < 4; i++) { t += 3000; assert.equal(await cachedPpidTable([700], stale.read, now), fresh, `tick ${i + 1} reads the fresh table`); }
  assert.equal(stale.reads(), 1, 'no further scan inside the TTL');
  primePpidTable(new Map(), now);
  assert.equal(await cachedPpidTable([700], stale.read, now), fresh, 'an empty (failed) read is never kept');
  invalidatePpidTable();
});

test('wiring: the feed keeps its fresh read as the cached table', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'rituals', 'runner.ts'), 'utf8');
  assert.match(src, /const fresh = process\.platform === 'win32' && needsFreshRead\(cands, tabLedger\) \? await readPpidTable\(\) : ppidOf;[\s\S]{0,260}if \(fresh !== ppidOf\) primePpidTable\(fresh\);/);
});
