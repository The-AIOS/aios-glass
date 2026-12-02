import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as crypto from 'crypto';
import { normalizeVerb, BUS_VERBS } from '../core/busVerbs';
import { latestAgentName, pickResume } from '../core/resumeTarget';
import { TIMINGS, decideAfterVerifyMiss, maxAttemptsFor, claimVerdict, triedBy, withTried, fulfillerId,
  surfaceForAncestry, parsePresence, processTreeRoot, type MissAction } from '../core/sendQueue';

/* THE CROSS-REPO DIFF-GUARD.
 *
 * `aios-app` and `aios-glass` both fulfil requests on the same bus, and contract 2 has them
 * RACE — so a request must behave identically whichever one wins. The two `sendQueue.ts` copies
 * had silently diverged by 248 lines, and `TIMINGS` — the block literally commented "these are
 * CONTRACT, not local tuning" — existed in only ONE of them. The only thing linking the surfaces
 * was a code comment reading `// Glass: MAX_HOLD_MS`.
 *
 * They agreed anyway, because someone hand-copied them. Nothing enforced it.
 *
 * A true diff cannot run here: these are separate repositories, so neither CI can see the other's
 * tree. What CAN travel is a HASH. Both repos record the same digest of the TIMINGS block, so
 * editing the contract in one repo fails that repo's test until the digest is updated — and the
 * digest is a 16-character string a human compares across the two PRs in one glance. It converts
 * silent drift into a visible, deliberate act.
 *
 * WHEN THIS FAILS: you changed TIMINGS. That is allowed — but it is a PROTOCOL change. Make the
 * identical edit in the other repo, recompute, update PROTOCOL_TIMINGS_SHA in BOTH, and update
 * the inbox README's invariants section. All in the same push, or a live fleet runs split-brain.
 */
const PROTOCOL_TIMINGS_SHA = '11c0cbf93fafbc91';

function timingsBlock(): string {
  const src = fs.readFileSync('src/core/sendQueue.ts', 'utf8');
  const m = /export const TIMINGS = \{[\s\S]*?\n\} as const;/.exec(src);
  assert.ok(m, 'the TIMINGS block must exist in this surface — it is the contract');
  return m![0];
}

test('PROTOCOL: the TIMINGS block is byte-identical across both fulfillers', () => {
  const sha = crypto.createHash('sha256').update(timingsBlock()).digest('hex').slice(0, 16);
  assert.equal(sha, PROTOCOL_TIMINGS_SHA,
    'TIMINGS changed. This is a PROTOCOL change: make the same edit in the sibling repo, update this SHA in BOTH, and update the inbox README — in one push.');
});

test('PROTOCOL: the values themselves are the agreed ones', () => {
  // Belt and braces: the hash catches edits, these catch a hash updated without thought.
  assert.equal(TIMINGS.QUEUE_CEILING_MS, 24 * 60 * 60 * 1000, 'a busy target is waited on until its next idle');
  assert.equal(TIMINGS.HOLD_STALE_MS, 24 * 60 * 60 * 1000 + 45 * 60 * 1000);
  assert.ok(TIMINGS.HOLD_STALE_MS > TIMINGS.QUEUE_CEILING_MS + TIMINGS.MAX_HOLD_MS, 'stale must exceed the WORST-CASE legitimate hold: queued to the ceiling, then watched for verification (should-fix 7)');
  assert.equal(TIMINGS.MAX_HOLD_MS, 30 * 60 * 1000);
  assert.ok(TIMINGS.HOLD_STALE_MS > TIMINGS.QUEUE_CEILING_MS, 'a LIVE holder waiting for an idle target must never look stale to a sibling');
  assert.equal(TIMINGS.RETIRE_TTL_MS, 10 * 60 * 1000);
  assert.equal(TIMINGS.MAX_RELEASES, 2);
  assert.equal(TIMINGS.MAX_DELIVERY_ATTEMPTS, 3);
  // MAX_HOLD_MS must stay below HOLD_STALE_MS or a claimer gives up after its hold is adoptable.
  assert.ok(TIMINGS.MAX_HOLD_MS < TIMINGS.HOLD_STALE_MS, 'a fulfiller must give up before its claim goes stale');
});

/* The four-way decision after a delivery that did not verify.
   Pure, so it can be exhaustively tested WITHOUT an extension host or an Electron window —
   which is the whole reason it lives in this module rather than inside each surface's async
   delivery loop, where the bug originally hid in two places at once. */

test('a verify miss on a LIVE target inside the hold budget never retires', () => {
  // The bug: "no sibling left" was read as "undeliverable" and a brief died in 20 seconds
  // with 29m40s of MAX_HOLD_MS unspent. Nothing below may return 'retire' while the target
  // is alive and the clock has not run out.
  for (const targetBusy of [false, true]) {
    for (const attempts of [0, 1, 2, 3, 9]) {
      const d = decideAfterVerifyMiss({ targetAlive: true, targetBusy, heldMs: 20_000, attempts });
      assert.notEqual(d.do, 'retire', `alive + 20s in must never retire (busy=${targetBusy} attempts=${attempts})`);
    }
  }
});

test('a BUSY target always waits — an empty transcript proves nothing mid-turn', () => {
  /* Ported from the App 2026-08-14. A session mid-turn has not had the OPPORTUNITY to write
     the turn, so silence is not evidence of a failed delivery. Reading it as failure is what
     produced FOUR deliveries of one request on 2026-08-12. */
  for (const attempts of [0, 1, 2, 3, 99]) {
    const d = decideAfterVerifyMiss({ targetAlive: true, targetBusy: true, heldMs: 60_000, attempts });
    assert.equal(d.do, 'wait', `busy must wait, not ${d.do} (attempts=${attempts})`);
    assert.match(d.reason, /busy/);
  }
});

test('an ALREADY-TYPED message is never handed to a sibling', () => {
  /* Reaching this function means the surface typed the message successfully (a surface that could
     not type it takes the no-terminal path, which is the case release was built for). Handing an
     already-typed request to a sibling asks a second surface to type it again: double delivery,
     which this protocol calls explicitly worse than latency.
     And with one fulfiller running there is no sibling, so the release came back to the same
     surface, which re-typed it and burned a release — twice, to MAX_RELEASES, one step from
     retiring work that had already completed as a FALSE dead letter. */
  for (const targetBusy of [false, true]) {
    for (const attempts of [0, 1, 2, 3, 99]) {
      for (const heldMs of [0, 60_000, TIMINGS.MAX_HOLD_MS - 1]) {
        const d = decideAfterVerifyMiss({ targetAlive: true, targetBusy, heldMs, attempts });
        assert.notEqual(d.do as string, 'release',
          `a typed message must never be handed to a sibling (busy=${targetBusy} attempts=${attempts} held=${heldMs})`);
      }
    }
  }
});

test('sends are capped, patience is not', () => {
  const idle = { targetAlive: true, targetBusy: false, heldMs: 60_000 };
  assert.equal(decideAfterVerifyMiss({ ...idle, attempts: TIMINGS.MAX_DELIVERY_ATTEMPTS - 1 }).do, 'retry');
  // out of sends but still inside the hold: WAIT. Retrying forever would re-type the message
  // every verify window for 30 minutes — double delivery, which is worse than the delay.
  assert.equal(decideAfterVerifyMiss({ ...idle, attempts: TIMINGS.MAX_DELIVERY_ATTEMPTS }).do, 'wait');
  assert.equal(decideAfterVerifyMiss({ ...idle, attempts: 99 }).do, 'wait');
});

test('REGRESSION — the captured live request must not produce another delivery', () => {
  /* The live request file, read from the inbox at 20:42 on 2026-08-12:
       { action: 'send', name: '<coordinator>', prompt: '<a slash command>',
         releases: 2, _claim: { surface: 'app', pid: <alive>, at: <212s earlier> } }
     releases was at MAX_RELEASES, the claimer was ALIVE, and the target was busy. This exact
     state must yield WAIT. The old code yielded 'release' → re-claim → re-type. */
  const captured = { targetAlive: true, targetBusy: true, heldMs: 212_000, attempts: 1 };
  const d = decideAfterVerifyMiss(captured);
  assert.equal(d.do, 'wait', `the captured state must wait, got '${d.do}': ${d.reason}`);
  // and once it goes idle without the turn appearing, retrying is legitimate — bounded
  assert.equal(decideAfterVerifyMiss({ ...captured, targetBusy: false }).do, 'retry');
});

test('only a dead target or a spent hold budget retires a request', () => {
  const dead = decideAfterVerifyMiss({ targetAlive: false, targetBusy: false, heldMs: 0, attempts: 0 });
  assert.equal(dead.do, 'retire');
  assert.match(dead.reason, /no longer a live session/);
  const timedOut = decideAfterVerifyMiss({ targetAlive: true, targetBusy: false, heldMs: TIMINGS.MAX_HOLD_MS, attempts: 9 });
  assert.equal(timedOut.do, 'retire');
  assert.match(timedOut.reason, /held for \d+ min/);
  // one millisecond short of the budget is still not a failure
  assert.notEqual(decideAfterVerifyMiss({ targetAlive: true, targetBusy: false, heldMs: TIMINGS.MAX_HOLD_MS - 1, attempts: 9 }).do, 'retire');
});

test('a dead target beats every other consideration', () => {
  // Ordering matters: no amount of remaining budget makes a vanished session deliverable.
  assert.equal(decideAfterVerifyMiss({ targetAlive: false, targetBusy: true, heldMs: 0, attempts: 0 }).do, 'retire');
});

/* ── THE BEHAVIOURAL CONTRACT — the guard the TIMINGS hash cannot provide ─────
   TIMINGS is hashed because it is a data literal, identical in both repos. The FUNCTIONS around
   it cannot be: the two surfaces' lint regimes disagree about braces on single-statement bodies,
   so hashing `decideAfterVerifyMiss`'s source would fail forever and teach everyone to ignore the
   one test that guards cross-process behaviour — the failure mode of every check in this ticket.

   What CAN be identical is the DECISION TABLE. Same inputs, same action, on both surfaces. The
   table below is byte-identical across repos and hashed like TIMINGS, so changing the protocol on
   one surface without the other goes red — which is exactly how the two implementations silently
   diverged by 248 lines in the first place.

   WHEN THIS FAILS: you changed the decision. That is allowed — it is a PROTOCOL change. Make the
   identical edit in the sibling repo, recompute, update BEHAVIOUR_SHA in BOTH, and say so in the
   inbox README, in one push. */
const DECISION_VECTORS: ReadonlyArray<{ why: string; alive: boolean; busy: boolean; heldMin: number; attempts: number; cap?: number; want: MissAction }> = [
  { why: 'dead target, everything else fresh',      alive: false, busy: false, heldMin: 0,  attempts: 0, want: 'retire' },
  { why: 'dead target beats a busy reading',         alive: false, busy: true,  heldMin: 0,  attempts: 0, want: 'retire' },
  { why: 'hold budget spent',                       alive: true,  busy: false, heldMin: 30, attempts: 0, want: 'retire' },
  { why: 'busy mid-turn: silence is not failure',    alive: true,  busy: true,  heldMin: 1,  attempts: 0, want: 'wait'   },
  { why: 'busy stays waiting even out of sends',     alive: true,  busy: true,  heldMin: 1,  attempts: 9, want: 'wait'   },
  { why: 'idle with sends left: deliver again',      alive: true,  busy: false, heldMin: 1,  attempts: 0, want: 'retry'  },
  { why: 'idle, last send available',                alive: true,  busy: false, heldMin: 1,  attempts: 2, want: 'retry'  },
  { why: 'sends capped, time left: watch, never type', alive: true, busy: false, heldMin: 1, attempts: 3, want: 'wait'   },
  { why: 'the 2026-08-12 captured state',            alive: true,  busy: true,  heldMin: 3,  attempts: 1, want: 'wait'   },
  // A slash command is typed ONCE (cap 1) and then only watched — measured 2026-08-14, /help was
  // delivered three times because it writes no transcript record, so a miss was read as a failed
  // send. Waiting still catches a command that verifies late; re-typing catches neither.
  { why: 'slash command, first miss: never re-type', alive: true,  busy: false, heldMin: 1,  attempts: 1, cap: 1, want: 'wait'   },
  { why: 'slash command, cap not yet reached',       alive: true,  busy: false, heldMin: 1,  attempts: 0, cap: 1, want: 'retry'  },
  { why: 'a dead target still beats the cap',        alive: false, busy: false, heldMin: 1,  attempts: 0, cap: 1, want: 'retire' },
];
const BEHAVIOUR_SHA = 'e39f627771a97d53';

test('PROTOCOL: the decision table is byte-identical across both fulfillers', () => {
  const src = fs.readFileSync('src/test/protocolContract.test.ts', 'utf8');
  const m = /const DECISION_VECTORS: ReadonlyArray<\{[\s\S]*?\n\];/.exec(src);
  assert.ok(m, 'the decision table must exist in this surface — it is the contract');
  const sha = crypto.createHash('sha256').update(m[0]).digest('hex').slice(0, 16);
  assert.equal(sha, BEHAVIOUR_SHA,
    'The decision table changed. This is a PROTOCOL change: make the same edit in the sibling repo, update BEHAVIOUR_SHA in BOTH, and update the inbox README — in one push.');
});

test('PROTOCOL: every vector produces the agreed action on this surface', () => {
  for (const v of DECISION_VECTORS) {
    const got = decideAfterVerifyMiss({
      targetAlive: v.alive, targetBusy: v.busy, heldMs: v.heldMin * 60_000, attempts: v.attempts,
      maxAttempts: v.cap,
    });
    assert.equal(got.do, v.want, `${v.why}: expected '${v.want}', got '${got.do}' (${got.reason})`);
  }
});

test('a slash command is typed ONCE — the /help triple-delivery, as a unit test', () => {
  /* Measured live 2026-08-14 in an Extension Development Host: `/help` was delivered, the operator
     watched the help menu appear, and the transcript held 37 records / 3 user records / ZERO
     containing the needle — the CLI handles it client-side and writes nothing. Verification
     therefore failed for a delivery that had plainly succeeded, and the command was typed THREE
     times before MAX_DELIVERY_ATTEMPTS stopped it.
     Retry only pays when a miss is EVIDENCE of a failed send. For a slash command it is not, so
     attempts 2 and 3 were pure cost — a visible duplicate for the operator, no information for us. */
  assert.equal(maxAttemptsFor('/help'), 1, 'a slash command gets one attempt');
  assert.equal(maxAttemptsFor('/aios:today'), 1);
  assert.equal(maxAttemptsFor('  /config'), 1, 'leading whitespace does not change the shape');
  assert.equal(maxAttemptsFor('respond with: bus ok'), TIMINGS.MAX_DELIVERY_ATTEMPTS, 'plain text keeps the protocol default');
  assert.equal(maxAttemptsFor('hello /help'), TIMINGS.MAX_DELIVERY_ATTEMPTS, 'a command mid-sentence is not a command');

  // and the decision agrees with the gate, which is the whole reason the cap is passed in
  const miss = { targetAlive: true, targetBusy: false, heldMs: 60_000 };
  assert.equal(decideAfterVerifyMiss({ ...miss, attempts: 1, maxAttempts: maxAttemptsFor('/help') }).do, 'wait',
    'after one attempt a slash command must WAIT, never re-type');
  assert.equal(decideAfterVerifyMiss({ ...miss, attempts: 1, maxAttempts: maxAttemptsFor('plain text') }).do, 'retry',
    'plain text still retries — it produces a verifiable turn, so a miss IS evidence');
  // it still waits out the hold budget rather than giving up: /config DOES write a record and may
  // verify late, while /help never will. Waiting covers both; re-typing covers neither.
  assert.notEqual(decideAfterVerifyMiss({ ...miss, attempts: 1, maxAttempts: 1 }).do, 'retire');
});

test('DELIBERATE EDGE CASE: a path-shaped prompt is treated as a command', () => {
  /* Documented rather than out-smarted. Consequence: if such a message were genuinely dropped it
     dead-letters LOUDLY instead of retrying — the safe direction. A path-vs-command heuristic
     would be wrong in subtler ways than this is. */
  assert.equal(maxAttemptsFor('/Users/someone/notes/file.md please read this'), 1);
});

test('the delivery cap gates the SEND, not just the log line', () => {
  /* Parity with the App's guard, added 2026-08-14 — Glass had the same fix in its code (the
     comment above its gate says so) and no test holding it there. A 'wait' verdict does
     `continue`, which re-enters the delivery branch, so a cap enforced only in the after-a-miss
     decision caps NOTHING: the loop keeps re-typing for the whole hold budget.
     Pinned to the ORDER of gate-then-counter, not to the cap expression, so a legitimate change
     to how the cap is computed does not turn this red. */
  const src = fs.readFileSync('src/extension.ts', 'utf8');
  const gate = src.search(/attempts >= (maxAttemptsFor\(|TIMINGS\.MAX_DELIVERY_ATTEMPTS)/);
  assert.ok(gate > 0, 'the cap must be checked BEFORE delivering, whatever the cap expression is');
  const bump = src.indexOf('attempts++', gate);
  assert.ok(bump > gate, 'the guard must precede the attempt counter, or it runs too late');
  assert.match(src, /maxAttemptsFor\(/, 'the send gate must use the per-text cap');
});

test('REGRESSION — a surface never re-claims its own release (the 19:43 self-loop)', () => {
  /* Captured live 2026-08-14 from ~/.aios/logs/command-bus.log, three lines 100ms apart:
       19:43:05.242 [app:6322] released relay-test.json for a sibling (no pane by that name…); release 1/2
       19:43:05.342 [app:6322] released relay-test.json for a sibling (no pane by that name…); release 2/2
       19:43:05.444 [app:6322] DEAD LETTER — a message to 'bus-test' was never delivered
     The App claimed a send for a session hosted in the IDE, correctly found no pane, handed it to
     "a sibling" — and re-claimed its own release twice, spending MAX_RELEASES before Glass's
     watcher ever fired. The message never reached the only surface that could deliver it.
     The bias is structural: a release writes back into the directory the releaser is already
     watching with a hot watcher, while a sibling waits on an OS notification. */
  const fresh = 0, stale = TIMINGS.RETIRE_TTL_MS;

  // before the fix: an unaddressed request is always claimable, so the releaser takes it back
  assert.equal(claimVerdict(undefined, 'app', fresh, TIMINGS.RETIRE_TTL_MS, [], 'app:1'), 'claim');

  // after: the surface that already tried must not claim again
  assert.equal(claimVerdict(undefined, 'app', fresh, TIMINGS.RETIRE_TTL_MS, ['app:1'], 'app:1'), 'skip',
    'the releaser must not re-claim its own release');
  // …while the sibling still can, which is the whole point of releasing
  assert.equal(claimVerdict(undefined, 'glass', fresh, TIMINGS.RETIRE_TTL_MS, ['app:1'], 'glass:2'), 'claim',
    'the sibling the release was FOR must still be able to take it');
});

test('NOTHING ROTS — a handed-back request nobody takes dead-letters instead of sitting forever', () => {
  /* `_tried` would otherwise trade a false dead letter for a SILENT one: with no sibling running,
     the releaser skips its own file and nothing else ever fires. So the same grace an absent
     addressee gets applies here, and then the request is retired honestly. */
  assert.equal(claimVerdict(undefined, 'app', TIMINGS.RETIRE_TTL_MS, TIMINGS.RETIRE_TTL_MS, ['app:1'], 'app:1'), 'retire');
  assert.equal(claimVerdict(undefined, 'app', TIMINGS.RETIRE_TTL_MS - 1, TIMINGS.RETIRE_TTL_MS, ['app:1'], 'app:1'), 'skip',
    'one millisecond short of the grace is still a sibling’s chance');
});

test('addressing still wins over tried — an addressed request is never touched by the other surface', () => {
  // Ordering matters: `surface` is an instruction, `_tried` is history. The instruction comes first.
  assert.equal(claimVerdict('glass', 'app', 0, TIMINGS.RETIRE_TTL_MS, []), 'skip');
  assert.equal(claimVerdict('glass', 'app', 0, TIMINGS.RETIRE_TTL_MS, ['glass:2'], 'app:1'), 'skip',
    'even if glass already tried, app must not take a glass-addressed request while it is fresh');
  assert.equal(claimVerdict('glass', 'glass', 0, TIMINGS.RETIRE_TTL_MS, []), 'claim',
    'and the addressee itself still claims');
});

test('triedBy / withTried: tolerant of junk, idempotent, order-preserving, non-mutating', () => {
  assert.deepEqual(triedBy(undefined), []);
  assert.deepEqual(triedBy({}), []);
  assert.deepEqual(triedBy({ _tried: 'app:1' }), [], 'a string is not a list — do not guess');
  assert.deepEqual(triedBy({ _tried: ['app:1', 7, null, 'glass:2'] }), ['app:1', 'glass:2'], 'junk dropped');
  assert.equal(fulfillerId('app', 1234), 'app:1234', 'the id is the pair `_claim` already records');
  assert.deepEqual(withTried({}, 'app:1')._tried, ['app:1']);
  assert.deepEqual(withTried({ _tried: ['app:1'] }, 'app:1')._tried, ['app:1'], 'idempotent');
  assert.deepEqual(withTried({ _tried: ['app:1'] }, 'glass:2')._tried, ['app:1', 'glass:2'], 'order preserved');
  const orig: Record<string, unknown> = { _tried: ['app:1'] };
  withTried(orig, 'glass:2');
  assert.deepEqual(orig._tried, ['app:1'], 'returns a copy — the release path re-reads the file');
});

test('MULTI-WINDOW — a second window of the SAME surface is still a valid sibling', () => {
  /* The reason `_tried` is keyed by instance and not by surface name. This file's own release doc
     says "another window may own that terminal", and MAX_RELEASES is documented as "sibling-window
     handoffs" — so two App windows are two candidate fulfillers of one surface. Keying by surface
     would have blocked the exact handoff the bound exists for.
     Caught 2026-08-14 when a leftover dev instance raced a fresh one and both were 'app'. */
  const tried = ['app:1000'];
  assert.equal(claimVerdict(undefined, 'app', 0, TIMINGS.RETIRE_TTL_MS, tried, 'app:1000'), 'skip',
    'the instance that released must abstain');
  assert.equal(claimVerdict(undefined, 'app', 0, TIMINGS.RETIRE_TTL_MS, tried, 'app:2000'), 'claim',
    'a DIFFERENT window of the same surface is a legitimate sibling');
  assert.equal(claimVerdict(undefined, 'glass', 0, TIMINGS.RETIRE_TTL_MS, tried, 'glass:3000'), 'claim',
    'and the other surface, as before');
  // no id supplied (a caller that does not know its own identity) → never blocked
  assert.equal(claimVerdict(undefined, 'app', 0, TIMINGS.RETIRE_TTL_MS, tried), 'claim');
});

test('surfaceForAncestry: nearest ancestor wins, and NEITHER is a supported answer', () => {
  /* The requester-side half of surface awareness: a session that wants a worker in the surface it
     already lives in derives that from its own process ancestry, compared against the pids the
     surfaces announce. Pids, not process names — Glass runs inside whatever IDE the operator uses
     (Antigravity, VS Code, Cursor, Windsurf), so a name list breaks the day they switch. */
  const present = [{ surface: 'app', pid: 100 }, { surface: 'glass', pid: 200 }];
  assert.equal(surfaceForAncestry([9, 8, 100, 1], present), 'app');
  assert.equal(surfaceForAncestry([9, 200, 1], present), 'glass');
  // NEAREST wins: a dev host running inside the App resolves to the inner surface
  assert.equal(surfaceForAncestry([9, 200, 100, 1], present), 'glass', 'nearest ancestor, not outermost');
  /* undefined is NOT an error — a `spawn`-wrapper session in a plain Terminal window belongs to
     neither surface, and those must stay reachable. Callers treat it as "let them race". */
  assert.equal(surfaceForAncestry([9, 8, 1], present), undefined);
  assert.equal(surfaceForAncestry([], present), undefined);
  assert.equal(surfaceForAncestry([100], []), undefined, 'nothing announced → nothing derivable');
});

test('parsePresence rejects junk rather than inventing a surface', () => {
  /* A malformed or absent presence record must read as "not running". Guessing would route a spawn
     into a surface that is not there, which fails later and further from the cause. */
  assert.deepEqual(parsePresence({ surface: 'app', pid: 42 }), { surface: 'app', pid: 42 });
  assert.equal(parsePresence(undefined), undefined);
  assert.equal(parsePresence({}), undefined);
  assert.equal(parsePresence({ surface: 'app' }), undefined, 'no pid');
  assert.equal(parsePresence({ surface: 'nope', pid: 42 }), undefined, 'not a known surface');
  assert.equal(parsePresence({ surface: 'app', pid: 'x' }), undefined, 'pid must be a number');
  assert.equal(parsePresence({ surface: 'app', pid: Infinity }), undefined, 'and finite');
});

test('the presence file lives OUTSIDE the inbox — the watchers claim *.json', () => {
  /* A presence record written into the inbox would be picked up as a request and "fulfilled".
     Asserted because the mistake is invisible until something tries to spawn a session named after
     a surface. */
  const src = fs.readFileSync('src/extension.ts', 'utf8');
  const m = /['"`]\.aios['"`],\s*['"`]surfaces['"`]/.exec(src);
  assert.ok(m, 'presence must be written under ~/.aios/surfaces');
  assert.doesNotMatch(src, /spawn-inbox['"`]\),\s*`\$\{[a-zA-Z_]*[Ss]urface\}\.json`/,
    'never inside the inbox directory');
});

test('processTreeRoot finds the pid a session actually sees, and cannot hang', () => {
  /* The bug this fixes, measured 2026-08-14 in a live dev host: Glass announced its EXTENSION HOST
     (53705, a "Helper (Plugin)" process) while a terminal it owns descended from the ptyHost
     (92733, a plain "Helper"). Siblings — both children of the IDE's Electron root 92519 — so every
     IDE-hosted session derived "neither", defeating the whole point of the record. Both resolve to
     92519, which is the pid to announce. */
  const tree: Record<number, number> = { 66663: 66468, 66468: 92733, 92733: 92519, 92519: 1, 53705: 92519 };
  const parentOf = (p: number) => tree[p] ?? 0;
  assert.equal(processTreeRoot(53705, parentOf), 92519, 'the extension host resolves to the IDE root');
  assert.equal(processTreeRoot(66663, parentOf), 92519, 'and so does a terminal session under it');
  assert.equal(processTreeRoot(92519, parentOf), 92519, 'a root resolves to itself');

  // an unreadable parent stops the walk rather than returning something wrong
  assert.equal(processTreeRoot(4242, () => 0), 4242);
  // a cycle must terminate — a hang here would block startup, which is worse than a wrong answer
  const cyclic = (p: number) => (p === 7 ? 8 : 7);
  assert.ok([7, 8].includes(processTreeRoot(7, cyclic)), 'a cycle terminates');
  // and a pathologically deep tree is bounded
  /* Step by 2 so the walk never lands on pid 1 — that value is the reached-init sentinel and
     returns immediately, which is what made the first version of this assertion wrong. */
  assert.equal(processTreeRoot(0, (p) => p + 2), 64, 'bounded at 32 hops');
});

test('the generated inbox README does not enumerate rungs — one table, and it is not ours', () => {
  /* The rung-table fix's second half, and Glass is where it actually bit. The App shipped this fix in
     v0.9.2 and it did NOT reach the operator's disk, because `shouldWrite` defers to a current
     Glass-stamped doc by design ("if (byGlass) return false") — so on any machine with the
     extension installed, GLASS is the writer and Glass's copy was the stale one.
     It documented `"tier": "mechanical" | "judgment"` — a closed set of two — after the ladder
     had grown to five, while the file it writes says of itself that it is "rewritten to match
     the handler actually running". Worse than ordinary drift: `CLAUDE.md` names this README the
     protocol's AUTHORITY, so an agent following the documented path concluded `fast` and
     `scale` were invalid and fell back to a legacy alias.
     The fix is not a longer list — a generated doc must not restate a fact it does not own.
     `aios-app`'s src/test/inboxReadme.test.ts carries the identical assertions, so either repo
     drifting fails its own suite. */
  const src = fs.readFileSync('src/extension.ts', 'utf8');
  assert.doesNotMatch(src, /"tier":\s*\\?"mechanical\\?"\s*\|\s*\\?"judgment\\?"/,
    'a closed rung list drifts, and this file is treated as authoritative');
  assert.match(src, /resolve-tier --list/, 'it must say where the real list lives');
  assert.match(src, /MODEL-ROUTING\.md/, 'and where the meaning of each rung lives');
  assert.match(src, /refused with a dead letter/, 'and that guessing is safe');
});

test('every keyboard chord is unique, and opening Glass has one that works from cold', () => {
  /* Two findings, one test, because they were found together.
     (1) NO CHORD IS DUPLICATED. `aios.openHome` was nearly bound to `cmd+alt+g g`, which
     `aios.goWithAgents` already owned — the mistake came from reading a TRUNCATED list of the
     keybindings and concluding the letter was free. A duplicate chord does not error; the IDE
     silently picks one, so nothing would have surfaced it.
     (2) OPENING GLASS NEEDS A COLD-START PATH. `cmd+alt+g h` → `aios.toggleHome` calls
     `HomeViewProvider.current?.toggleHome()`, which no-ops when the provider has never been
     instantiated — i.e. exactly when the operator cannot find the status-bar button and reaches
     for the keyboard. `aios.openHome` runs `aios.home.focus`, which reveals from cold, and it
     had no binding at all: the button was the only way in. */
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8')) as
    { contributes: { keybindings: { command: string; key: string; mac?: string }[] } };
  const kb = pkg.contributes.keybindings;

  const macs = kb.map((k) => k.mac ?? k.key);
  const dupes = macs.filter((m, i) => macs.indexOf(m) !== i);
  assert.deepEqual(dupes, [], `duplicate chords bind silently: ${dupes.join(', ')}`);

  const open = kb.filter((k) => k.command === 'aios.openHome');
  assert.equal(open.length, 1, 'aios.openHome needs exactly one chord — it is the cold-start path');

  const src = fs.readFileSync('src/extension.ts', 'utf8');
  assert.match(src, /'aios\.openHome', \(\) => vscode\.commands\.executeCommand\('aios\.home\.focus'\)/,
    'openHome must REVEAL the view, not toggle a provider that may not exist');
});

test('presence is WIRED to the shared decision, on all three paths', () => {
  /* Presence, glass half. The App shipped its side in v0.9.2; a `glass.json` advertising a pid
     dead since 2026-08-14 sat beside it for three weeks. The liveness check is still the real
     defence — a crashed extension host cannot clean up.
     WHAT is decided now lives in core/presence and is tested purely there. What this asserts is
     the WIRING, because that is where the defect was: the retract checked ownership and the
     announce checked nothing, so the record belonged to whoever wrote last. The previous version
     of this test asserted the literal text of the retract — the one path that was already
     right — and said nothing about the entrance. Two IDE windows is all it took. */
  const src = fs.readFileSync('src/extension.ts', 'utf8');
  assert.match(src, /presenceVerdict\([\s\S]{0,80}?'leave'/,
    'ARRIVING must defer to a live incumbent — this is the half that was missing');
  assert.match(src, /mayRetract\(parsePresenceRecord\(readRec\(\)\), root\)/,
    'LEAVING must not delete a record it does not own');
  assert.match(src, /setInterval\(\(\) => \{ try \{ claim\('re-claimed'\)/,
    'and a heal re-claims a record naming nobody alive — the only path that survives a crash');
  assert.match(src, /clearInterval\(heal\)/, 'the heal timer is disposed with the extension');

  /* Liveness by signal, never by process name — this surface cannot be identified by name, which
     is the whole reason the record holds a pid. */
  assert.match(src, /process\.kill\(pid, 0\)/, 'signal 0 is the liveness probe');
  assert.match(src, /!== 'ESRCH'/,
    'only ESRCH proves absence: EPERM is a process that exists and is not ours to signal');

  assert.match(src, /context\.subscriptions\.push\(\{\s*\n\s*dispose: \(\) => \{/,
    'a disposable, not deactivate() — the host disposes on unload, reload AND update');
  assert.match(src, /fs\.unlinkSync\(pfile\)/);
});

/* Where this surface reads the verb, and where it acts on it. The App parses in core and
   dispatches in main; Glass does both in extension.ts. Only these bindings differ. */
const VERB_PARSER = 'src/extension.ts';
const DISPATCHER = 'src/extension.ts';
const DISPATCH_FN = 'const consumeSpawnRequest';
const LAUNCH = 'launchSpawn(';

/* ── THE VERB CONTRACT ──────────────────────────────────────────────
   Same shape as the decision table above, for the same reason: the App and Glass are two
   independent fulfillers, and the thing that must never diverge is what a request's `action`
   means. `core/busVerbs.ts` is copied byte-identical into both repos and both dispatchers
   delegate to it, so this hashes the MODULE rather than a restatement of it.

   WHEN THIS FAILS: you changed the verb set or the absent/unknown rule. That is allowed — it is a
   PROTOCOL change. Make the identical edit in the sibling repo, update VERBS_SHA in BOTH, and
   update the spawn-inbox README, in one push. */
const VERBS_SHA = '7bebc055e1367175';

test('PROTOCOL: the verb module is byte-identical across both fulfillers', () => {
  const src = fs.readFileSync('src/core/busVerbs.ts', 'utf8');
  const sha = crypto.createHash('sha256').update(src).digest('hex').slice(0, 16);
  assert.equal(sha, VERBS_SHA,
    'core/busVerbs.ts changed. This is a PROTOCOL change: make the same edit in the sibling repo, update VERBS_SHA in BOTH, and update the spawn-inbox README — in one push.');
});

/* The RESOLUTION rule is protocol too, for a reason that is easy to miss: an unaddressed request
   is RACED for, so if the two surfaces disagreed about which session a name resolves to, the same
   `resume` would reopen different sessions depending on who won — non-determinism that would look
   like a Claude bug, not ours. core/resumeTarget.ts is therefore copied byte-identical as well. */
const RESUME_SHA = 'b84a104ab0ddda2b';

test('PROTOCOL: the name→session resolution is byte-identical across both fulfillers', () => {
  const src = fs.readFileSync('src/core/resumeTarget.ts', 'utf8');
  const sha = crypto.createHash('sha256').update(src).digest('hex').slice(0, 16);
  assert.equal(sha, RESUME_SHA,
    'core/resumeTarget.ts changed. This is a PROTOCOL change: make the same edit in the sibling repo, update RESUME_SHA in BOTH, and update the spawn-inbox README — in one push.');
});

/* The ATTENTION contract is shared for a reason the UI hides: the two surfaces answer the same
   question — "what is waiting on you, and what have you already seen" — on one machine, about
   one set of sessions. If they disagreed about when a block is ENTERED, or about what counts as
   SEEN, the operator would get two different answers from two windows onto the same registry,
   and each would look correct on its own. The UI is per-surface by design (a Dock badge here, a
   status-bar item there); the DEFINITIONS are not. core/attention.ts is copied byte-identical. */
const ATTENTION_SHA = 'b922c4e05a1d522d';

test('PROTOCOL: the attention counters are byte-identical across both surfaces', () => {
  const src = fs.readFileSync('src/core/attention.ts', 'utf8');
  const sha = crypto.createHash('sha256').update(src).digest('hex').slice(0, 16);
  assert.equal(sha, ATTENTION_SHA,
    'core/attention.ts changed. This is a shared CONTRACT: make the same edit in the sibling repo '
    + 'and update ATTENTION_SHA in BOTH, in one push. Diverging here means two windows onto the '
    + 'same sessions disagreeing about what you have already seen.');
});

/* PRESENCE is shared for the reason the two implementations proved by both getting it wrong:
   they write to ONE directory, on one machine, answering one question an agent gates on — "is a
   fulfiller alive, and which pid". Each enforced ownership only where a process LEAVES, so the
   record named whoever wrote last rather than whoever was running, and a second instance that
   started late and quit early deleted the record out from under the one still serving. Both
   comments claimed the case was covered. A rule about who may own a shared record cannot live
   in two places and stay the same rule. core/presence.ts is copied byte-identical. */
const PRESENCE_SHA = '303e7d68bf76a85f';

test('PROTOCOL: presence ownership is byte-identical across both surfaces', () => {
  const src = fs.readFileSync('src/core/presence.ts', 'utf8');
  const sha = crypto.createHash('sha256').update(src).digest('hex').slice(0, 16);
  assert.equal(sha, PRESENCE_SHA,
    'core/presence.ts changed. This is a shared CONTRACT: make the same edit in the sibling repo '
    + 'and update PRESENCE_SHA in BOTH, in one push. Diverging here means one surface deleting a '
    + 'record the other is still serving, and every agent concluding no surface exists.');
});

/* THE BUS DECISIONS THEMSELVES, and this is the gap that existed until 2026-09-15. Only the
   TIMINGS slice of sendQueue.ts was pinned, plus the decision TABLE in this test file — never the
   implementation that reads them. So `decideSend`, `claimVerdict`, `verifyVerdict`, `canAdoptHold`
   and `parseClaim` — the functions both fulfillers run while RACING for the same request — could
   diverge with nothing to catch it. Measured that day: seven symbols already differed. All seven
   turned out harmless (brace style, an Array where the sibling used a Set, and a hold reason that
   was simply more informative on one side), but harmless-by-luck is not a property you can keep.
   The file could not be pinned before because MY_SURFACE lived in it — the one value that MUST
   differ per surface. It now lives beside each surface's own code, and the rest is pinned whole. */
const SENDQUEUE_SHA = 'ea38136b982c6a81';

test('PROTOCOL: the bus decisions are byte-identical across both fulfillers', () => {
  const src = fs.readFileSync('src/core/sendQueue.ts', 'utf8');
  const sha = crypto.createHash('sha256').update(src).digest('hex').slice(0, 16);
  assert.equal(sha, SENDQUEUE_SHA,
    'core/sendQueue.ts changed. This is a shared CONTRACT: make the same edit in the sibling repo '
    + 'and update SENDQUEUE_SHA in BOTH, in one push. Diverging here means the two fulfillers '
    + 'deciding differently about one request they are both racing for.');
  /* The DECLARATION, not the word. Aimed at `/MY_SURFACE/` this fired on the comment that
     explains why the declaration is absent — a guard sensitive to its own documentation. */
  assert.doesNotMatch(src, /export const MY_SURFACE/,
    'MY_SURFACE must differ per surface, so it cannot live in a byte-identical file — that is '
    + 'exactly what made this file unpinnable. Each surface declares its own.');
});

/* The request BODY, byte-identical for the same reason: contract 2 has both surfaces racing, so a
   request must survive identically whichever one wins. This file carried a comment asking for
   byte-identity and drifted from its sibling anyway — a comment is not a guard. */
const BUSPAYLOAD_SHA = 'f618dddcc50c5e72';

test('PROTOCOL: the request payload is byte-identical across both fulfillers', () => {
  const src = fs.readFileSync('src/core/busPayload.ts', 'utf8');
  const sha = crypto.createHash('sha256').update(src).digest('hex').slice(0, 16);
  assert.equal(sha, BUSPAYLOAD_SHA,
    'core/busPayload.ts changed. Make the same edit in the sibling repo and update BUSPAYLOAD_SHA '
    + 'in BOTH, in one push.');
});

test('PROTOCOL: a renamed session resolves by its LATEST name, and never to itself', () => {
  const rec = (n: string) => JSON.stringify({ type: 'agent-name', agentName: n });
  assert.equal(latestAgentName([rec('app-walker'), rec('aios-app')].join('\n')), 'aios-app');
  assert.equal(pickResume('w', [
    { sessionId: 'nnnn1111-n1n1-4n1n-8n1n-nnnn11112222', mtimeMs: 9, latestName: 'w' },
    { sessionId: 'oooo1111-o1o1-4o1o-8o1o-oooo11112222', mtimeMs: 1, latestName: 'w' },
  ]), 'nnnn1111-n1n1-4n1n-8n1n-nnnn11112222');
  assert.equal(pickResume('w', [{ sessionId: 'mmmm1111-m1m1-4m1m-8m1m-mmmm11112222', mtimeMs: 9, latestName: 'w' }], 'mmmm1111-m1m1-4m1m-8m1m-mmmm11112222'), undefined);
});

test('PROTOCOL: absent means spawn, unrecognised means refuse', () => {
  /* The two halves of the one rule that resume made load-bearing. Absent is contract-1
     back-compat (`{name, task}` requests still exist); unrecognised is a typo, and answering a
     typo'd `"resmue"` with a spawn hands back a fresh something for a request that named a
     someone — the exact substitution resume exists to prevent. */
  assert.equal(normalizeVerb(undefined), 'spawn', 'contract-1 {name, task}');
  assert.equal(normalizeVerb(''), 'spawn');
  assert.equal(normalizeVerb('   '), 'spawn');
  assert.equal(normalizeVerb(42), 'spawn', 'a non-string action is no action at all');
  for (const v of BUS_VERBS) {
    assert.equal(normalizeVerb(v), v);
    assert.equal(normalizeVerb(`  ${v.toUpperCase()} `), v, 'case and space are not significant');
  }
  assert.equal(normalizeVerb('resmue'), 'unknown', 'a typo must never be guessed into a verb');
  assert.equal(normalizeVerb('frobnicate'), 'unknown');
  assert.equal(normalizeVerb('re sume'), 'unknown');
});

test('PROTOCOL: this surface refuses an unknown verb before launching anything', () => {
  /* Each surface implements the dispatch itself, so this reads the source rather than the
     module: the shared rule is only worth having if the local dispatcher actually consults it
     and stops. */
  const strip = (f: string) => fs.readFileSync(f, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
  const parser = strip(VERB_PARSER);
  assert.doesNotMatch(parser, /back-compat with plain/, 'the comment stripper did not strip');
  assert.match(parser, /function |=>/, 'the comment stripper ate the code');
  assert.match(parser, /normalizeVerb\(/, 'the verb must be read through the shared rule, not restated');
  /* Scoped to the dispatch function's own body: searching the whole file would match
     the launcher's DEFINITION (and its import), both of which legitimately precede the check. */
  const whole = strip(DISPATCHER);
  const body = whole.slice(whole.indexOf(DISPATCH_FN));
  assert.ok(whole.includes(DISPATCH_FN), 'the dispatch function must exist — this guard reads the wrong file otherwise');
  const refusal = body.indexOf("=== 'unknown'");
  assert.ok(refusal > 0, 'the dispatcher must handle the unknown verb explicitly');
  const launch = body.indexOf(LAUNCH);
  assert.ok(launch > 0, 'the launcher must be called from the dispatcher — this guard proves nothing otherwise');
  assert.ok(refusal < launch, 'the refusal must come before any launcher runs');
});

/* The resume index is ONE file in two repos (Glass agents/resumeIndex.ts, App
   main/resumeIndex.ts). Pinned whole, like sendQueue: an edit on one side alone goes red. */
const RESUME_INDEX_SHA = '2932f09b4970ba40';
test('PROTOCOL: the resume index is byte-identical across both fulfillers', () => {
  const src = fs.readFileSync('src/agents/resumeIndex.ts', 'utf8');
  assert.equal(crypto.createHash('sha256').update(src).digest('hex').slice(0, 16), RESUME_INDEX_SHA,
    'resumeIndex.ts changed: make the same edit in the sibling repo and update RESUME_INDEX_SHA in BOTH.');
});

const PRIVATE_RUN_SHA = '67ba0fba45112457';
test('PROTOCOL: private run files are written by byte-identical code in both surfaces', () => {
  const src = fs.readFileSync('src/bus/privateRun.ts', 'utf8');
  assert.equal(crypto.createHash('sha256').update(src).digest('hex').slice(0, 16), PRIVATE_RUN_SHA,
    'privateRun.ts changed: make the same edit in the sibling repo and update PRIVATE_RUN_SHA in BOTH.');
});

const HANDOFF_DIR_SHA = '2786ebadd05ba40a';
test('PROTOCOL: handed-over files get their own folder by byte-identical code in both surfaces', () => {
  const src = fs.readFileSync('src/bus/handoffDir.ts', 'utf8');
  assert.equal(crypto.createHash('sha256').update(src).digest('hex').slice(0, 16), HANDOFF_DIR_SHA,
    'handoffDir.ts changed: make the same edit in the sibling repo and update HANDOFF_DIR_SHA in BOTH.');
});

const SESSION_NAME_SHA = 'aaf47fb9c1d027da';
test('PROTOCOL: Ask AIOS names sessions with byte-identical code in both surfaces', () => {
  const src = fs.readFileSync('src/core/sessionName.ts', 'utf8');
  assert.equal(crypto.createHash('sha256').update(src).digest('hex').slice(0, 16), SESSION_NAME_SHA,
    'sessionName.ts changed: edit it in Glass, run sync-core in the App, and update SESSION_NAME_SHA in BOTH.');
});

/* The dialect and quoting of every line typed into a terminal (aios-glass#58). The App quotes its
   bus lines through the same file (aios-app#254, pinned there with the same sha), so both surfaces
   type the same thing into PowerShell. An edit on one side alone goes red on both. */
const SPAWN_SHELL_SHA = 'c97251f198f76edd';   // aios-glass#62: typedShellFor reads the terminal's shell (WSL is not Git Bash); splitsAsNativeArg, for Git Bash into claude.cmd too
test('PROTOCOL: lines typed into a terminal are quoted by byte-identical code in both surfaces', () => {
  const src = fs.readFileSync('src/core/spawnShell.ts', 'utf8');
  assert.equal(crypto.createHash('sha256').update(src).digest('hex').slice(0, 16), SPAWN_SHELL_SHA,
    'spawnShell.ts changed: edit it in Glass, run sync-core in the App, and update SPAWN_SHELL_SHA in BOTH.');
});
