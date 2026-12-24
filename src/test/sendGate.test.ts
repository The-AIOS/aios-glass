/** When a bus message may be typed into a Glass terminal (aios-app#433): with the box in sight, and without it. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendGate, TYPED_SETTLES_MS, type BoxLook } from '../core/sendGate';

const NOW = 1_800_000_000_000, MIN = 60_000;
const look = (state: BoxLook['state'], text = '', ago = 10 * MIN): BoxLook => ({ state, text, changedAt: NOW - ago });
const ask = (o: Partial<Parameters<typeof sendGate>[0]>) => sendGate({ look: undefined, typed: undefined, present: false, holdSince: undefined, now: NOW, ...o });

test('with the box in sight, its text decides, however old it is and wherever the operator is', () => {
  for (const ago of [10_000, 10 * MIN, 20 * 60 * MIN]) for (const present of [true, false]) {
    assert.deepEqual(ask({ look: look('text', 'half a prompt', ago), present }), { do: 'hold', why: 'box' });
    assert.deepEqual(ask({ look: look('empty', '', ago), present }), { do: 'type' });
  }
  assert.equal(ask({ look: look('empty', '', 2_000) }).do, 'hold', 'emptied two seconds ago: somebody is at the keys');
});

test('its own message, still in the box, gets its Enter and not a second copy', () => {
  const typed = { text: 'run the brief', at: NOW - 20_000 };
  assert.equal(ask({ look: look('text', 'run the brief', 19_000), typed }).do, 'enter');
  assert.equal(ask({ look: look('text', 'run the brief please', 5_000), typed }).do, 'hold', 'changed since');
  assert.equal(ask({ look: look('text', 'run the brief', 19_000) }).do, 'hold', 'control: this send never typed it');
  const tall = { text: 'one two three four', at: NOW - 20_000 };
  assert.equal(ask({ look: { ...look('text', 'three four', 19_000), cut: true }, typed: tall }).do, 'enter', 'a small terminal shows its end');
  assert.equal(ask({ look: look('text', 'three four', 19_000), typed: tall }).do, 'hold', 'control: a box that shows everything');
  const long = { text: 'the long brief '.repeat(65), at: NOW - 20_000 };
  assert.equal(ask({ look: look('text', '[Pasted text #1]', 20_000 - 500), typed: long }).do, 'enter');
  assert.equal(ask({ look: look('text', '[Pasted text #1]', 20_000 - TYPED_SETTLES_MS - 1), typed: long }).do, 'hold', 'a label that came later is somebody else\'s paste');
});

test('without the box in sight, a message waits while the operator is at that terminal, three minutes at most', () => {
  for (const unseen of [undefined, look('unknown')]) {
    assert.equal(ask({ look: unseen }).do, 'type');
    const first = ask({ look: unseen, present: true });
    assert.deepEqual(first, { do: 'hold', why: 'present', holdSince: NOW });
    assert.equal(ask({ look: unseen, present: true, holdSince: NOW - 3 * MIN + 1 }).do, 'hold');
    assert.equal(ask({ look: unseen, present: true, holdSince: NOW - 3 * MIN }).do, 'type');
  }
});
