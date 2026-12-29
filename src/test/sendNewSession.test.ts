/**
 * #107: a message to a session that has never had a prompt. Claude Code creates the transcript with the first prompt, so there is
 * no file to look at before typing, and the message is the first thing in it. The real deliverSend runs here, over a real
 * transcript in a scratch folder; the terminal, the registry and the clock are stand-ins.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as ts from 'typescript';
import * as queue from '@the-aios/surface-core/sendQueue';
import * as payload from '@the-aios/surface-core/busPayload';
import * as resolve from '@the-aios/surface-core/nameResolve';
import * as guards from '@the-aios/surface-core/sendGuards';
import { normalizeVerb } from '@the-aios/surface-core/busVerbs';
import { sessionKey } from '@the-aios/surface-core/nameMatch';
import { typedTextRefusal } from '../core/busText';
import { sendGate } from '../core/sendGate';
import { isRemoteControlSend, remoteControlSettle } from '../core/remoteControl';
import { TranscriptSince } from '../bus/transcriptSince';

const ext = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'extension.ts'), 'utf8');
const between = (from: string, to: string): string => { const i = ext.indexOf(from), j = ext.indexOf(to, i); assert.ok(i > 0 && j > i, from); return ext.slice(i, j); };
const SRC = between('const transcriptFor = (', '  /** Deliver a bus `send`.') + between('const deliverSend = async (', '  // Claim a request by RENAMING');
const ID = '11111111-2222-4333-8444-555555555555', WORDS = 'please read the notes and answer in one line';

/** One send to `worker`. `writes`: seconds after a type until Claude Code has it in the transcript (never: it was lost). */
async function send(opts: { sessionId?: string; before?: string[]; writes?: number }): Promise<{ outcome: string; typed: number; reason: string; log: string }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glass-new-session-')), project = path.join(dir, 'projects', '-a-project'), file = path.join(project, `${ID}.jsonl`);
  let now = 1_800_000_000_000; const due: { at: number; text: string }[] = [], lines: string[] = []; let typed = 0;
  const turn = (text: string): string => JSON.stringify({ type: 'user', timestamp: new Date(now).toISOString(), message: { role: 'user', content: text } }) + '\n';
  if (opts.before) { fs.mkdirSync(project, { recursive: true }); fs.writeFileSync(file, opts.before.map(turn).join('')); }
  const scope: Record<string, unknown> = {
    ...queue, ...payload, ...resolve, ...guards, normalizeVerbQ: normalizeVerb, sessionKey, typedTextRefusal, sendGate, isRemoteControlSend, remoteControlSettle, TranscriptSince, fs, path,
    Date: { now: () => now }, claudeConfigDir: () => dir, busPlugins: () => [], log: (l: string) => { lines.push(l); }, spillIfLong: (_n: string, text: string) => ({ text }),
    vscode: { window: { state: { focused: false }, activeTerminal: undefined, showWarningMessage: () => undefined } },
    listRunningAgents: async () => [{ name: 'worker', pid: 7, status: 'idle', sessionId: opts.sessionId ?? ID }],
    findAgentTerminal: async () => ({}), lookAtBox: async () => ({ state: 'empty', text: '', changedAt: 0 }), recordTyped: () => undefined,
    spawnInboxDir: dir, heldSends: () => [], archiveSuperseded: () => undefined, takeBatch: () => [],
    sleep: async (ms: number) => {
      now += ms;
      for (const d of due.splice(0)) if (d.at <= now) { fs.mkdirSync(project, { recursive: true }); fs.appendFileSync(file, turn(d.text)); } else due.push(d);
    },
    sendToSession: async (_n: string, text: string) => { typed++; if (opts.writes !== undefined) due.push({ at: now + opts.writes * 1000, text }); return 'typed'; },
  };
  for (const own of ['transcriptFor', 'safeNeedle', 'deliverSend']) delete scope[own];   // declared in the code that runs
  try {
    const js = ts.transpileModule(`${SRC}\nreturn deliverSend;`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const deliver = new Function(...Object.keys(scope), js)(...Object.values(scope)) as (name: string, prompt: string, from: undefined, held: string, note: { lastSendReason: string; supersededBy: string }) => Promise<string>;
    const note = { lastSendReason: '', supersededBy: '' }, outcome = await deliver('worker', WORDS, undefined, '', note);
    return { outcome, typed, reason: note.lastSendReason, log: lines.join('\n') };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('a session with no transcript yet: typed once, and confirmed once its transcript appears', async () => {
  for (const writes of [1, 12]) {
    const r = await send({ writes });
    assert.deepEqual([r.outcome, r.typed], ['verified', 1], `written after ${writes} s\n${r.log}`);
  }
});

test('a session that has a transcript is confirmed as before, and an old copy of the same words proves nothing', async () => {
  assert.deepEqual((({ outcome, typed }) => [outcome, typed])(await send({ before: ['hello'], writes: 1 })), ['verified', 1]);
  assert.deepEqual((({ outcome, typed }) => [outcome, typed])(await send({ before: [WORDS], writes: 1 })), ['verified', 1]);
  const lost = await send({ before: [WORDS] });
  assert.equal(lost.outcome, 'undeliverable', 'only the old copy is there');
});

test('a message that never arrives in a new session is still reported as not delivered', async () => {
  const r = await send({});
  assert.equal(r.outcome, 'undeliverable'); assert.match(r.reason, /without it ever appearing|without the message ever appearing/);
  assert.equal(r.typed, queue.maxAttemptsFor(WORDS), 'and typed no more often than for any other session');
});

test('no session id: nothing is typed, because nothing could be confirmed', async () => {
  const r = await send({ sessionId: '', writes: 1 });
  assert.deepEqual([r.outcome, r.typed], ['undeliverable', 0]);
});
