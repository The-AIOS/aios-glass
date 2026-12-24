/**
 * The session bus carries messages and the AIOS's own commands, and refuses the rest: the REAL
 * `activate()` drains a throwaway inbox, and every text Glass types into a terminal is recorded here.
 * Nothing is typed and nothing is started: the editor, the session registry and the process table are
 * stubbed, and a "session" is a transcript file this test writes.
 */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

type Body = Record<string, unknown>;
interface Case { id: string; body: Body; refused: boolean | string; live?: boolean; closed?: boolean; old?: boolean }

const CASES: Case[] = [
  { id: 'send-plain', live: true, refused: true, body: { action: 'send', prompt: '! touch x' } },
  { id: 'send-spaces', live: true, refused: true, body: { action: 'send', prompt: '   ! touch x' } },
  { id: 'send-newline', live: true, refused: true, body: { action: 'send', prompt: '\n! touch x' } },
  { id: 'send-cr', live: true, refused: true, body: { action: 'send', prompt: '\r! touch x' } },
  { id: 'send-ctrl', live: true, refused: true, body: { action: 'send', prompt: '\u0015! touch x' } },
  { id: 'send-long', live: true, refused: true, body: { action: 'send', prompt: '! touch x ' + 'y'.repeat(2000) } },
  { id: 'send-waited', live: true, old: true, refused: true, body: { action: 'send', prompt: '! touch x' } },   // its queue stamp would come first
  { id: 'send-as-task', live: true, refused: true, body: { action: 'send', task: '! touch x' } },
  { id: 'resume-live', live: true, refused: true, body: { action: 'resume', prompt: '! touch x' } },
  { id: 'resume-closed', closed: true, refused: true, body: { action: 'resume', prompt: ' ! touch x' } },
  { id: 'resume-closed-line', closed: true, refused: true, body: { action: 'resume', prompt: 'hello\n! touch x' } },
  { id: 'resume-fallback', refused: true, body: { action: 'resume', prompt: '! touch x', fallback: 'spawn' } },
  { id: 'spawn-plain', refused: true, body: { action: 'spawn', task: '! touch x' } },
  { id: 'spawn-no-verb', refused: true, body: { task: '\t! touch x' } },
  { id: 'spawn-line', refused: true, body: { action: 'spawn', task: 'hello\r\n  ! touch x' } },
  // slash commands: `refused` names the one the dead letter must name
  { id: 'cmd-send', live: true, refused: '/plugin', body: { action: 'send', prompt: '/plugin install x' } },
  { id: 'cmd-send-spaces', live: true, refused: '/reload-plugins', body: { action: 'send', prompt: '  /reload-plugins' } },
  { id: 'cmd-send-newline', live: true, refused: '/plugin', body: { action: 'send', prompt: '\n/plugin install x' } },
  { id: 'cmd-send-waited', live: true, old: true, refused: '/sandbox', body: { action: 'send', prompt: '/sandbox exclude x' } },
  { id: 'cmd-resume-live', live: true, refused: '/plugin', body: { action: 'resume', prompt: '/plugin install x' } },
  { id: 'cmd-resume-closed', closed: true, refused: '/plugin', body: { action: 'resume', prompt: '/plugin install x' } },
  { id: 'cmd-resume-fallback', refused: '/plugin', body: { action: 'resume', prompt: '/plugin install x', fallback: 'spawn' } },
  { id: 'cmd-spawn', refused: '/plugin', body: { action: 'spawn', task: '/plugin install x' } },
  { id: 'cmd-colon-reload', live: true, refused: '/reload:plugins', body: { action: 'send', prompt: '/reload:plugins' } },
  { id: 'cmd-colon-perm', live: true, refused: '/perm:issions', body: { action: 'send', prompt: '/perm:issions' } },
  { id: 'cmd-colon-spawn', refused: '/docs:x', body: { action: 'spawn', task: '\n  /docs:x' } },
  { id: 'cmd-colon-resume', closed: true, refused: '/docs:x', body: { action: 'resume', prompt: '/docs:x' } },
  // positive controls: these MUST go, or the refusals above prove nothing
  { id: 'ok-send', live: true, refused: false, body: { action: 'send', prompt: 'Done! Now run the tests, please' } },
  { id: 'ok-send-lines', live: true, refused: false, body: { action: 'send', prompt: 'hello\n! touch x' } },   // typed as the line naming its file
  { id: 'ok-send-cmd', live: true, refused: false, body: { action: 'send', prompt: '/aios:close-session --auto' } },
  { id: 'ok-send-plugin', live: true, refused: false, body: { action: 'send', prompt: '/mine:money now' } },
  { id: 'ok-spawn-line', refused: false, body: { action: 'spawn', task: 'review it:\n/code-review the PR' } },
  { id: 'ok-resume-line', closed: true, refused: false, body: { action: 'resume', prompt: 'go on:\n/code-review the PR' } },
  { id: 'ok-send-path', live: true, refused: false, body: { action: 'send', prompt: '/home/x/file.md read this' } },
  { id: 'ok-spawn-cmd', refused: false, body: { action: 'spawn', task: '/aios:ingest x' } },
  { id: 'ok-resume', closed: true, refused: false, body: { action: 'resume', prompt: 'carry on! please' } },
  { id: 'ok-spawn', refused: false, body: { action: 'spawn', task: 'say hello! and stop' } },
];

/** An editor that answers anything: every property is callable, constructible and answers the same way. */
function anything(): unknown {
  const f = function () { /* stub */ };
  const p: unknown = new Proxy(f, {
    get: (_t, k) => {
      if (k === 'then') return (ok?: (v: unknown) => unknown) => Promise.resolve(undefined).then(ok);   // an answer that resolves to nothing
      if (k === 'catch' || k === 'finally') return () => Promise.resolve(undefined);
      if (k === Symbol.toPrimitive || k === 'toString') return () => '';
      if (k === Symbol.iterator) return function* () { /* empty */ };
      return p;
    },
    set: () => true, apply: () => p, construct: () => p as object,
  });
  return p;
}
const over = (base: unknown, own: Record<string, unknown>): unknown =>
  new Proxy(base as object, { get: (t, k) => (typeof k === 'string' && k in own ? own[k] : Reflect.get(t, k)) });

test('the bus, run for real: what it does not pass on is a dead letter that says why, and nothing is typed or started', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bustext-int-'));
  const projects = path.join(tmp, 'claude', 'projects', 'p');
  const inbox = path.join(tmp, '.aios', 'spawn-inbox');
  fs.mkdirSync(inbox, { recursive: true });
  fs.mkdirSync(projects, { recursive: true });
  process.env.HOME = tmp;                          // nothing below may touch the real ~/.aios
  process.env.USERPROFILE = tmp;
  process.env.CLAUDE_CONFIG_DIR = path.join(tmp, 'claude');
  delete process.env.AIOS_BUS_DIR;
  delete process.env.AIOS_BUS_DISABLED;
  assert.equal(os.homedir(), tmp, 'the home folder is the throwaway one');

  const sid = (i: number): string => `0b5c2a4e-1111-4222-8333-${String(i).padStart(12, '0')}`;
  const pidOf = (i: number): number => 4_200_000 + i;
  const shellOf = (i: number): number => 4_300_000 + i;
  CASES.forEach((c, i) => {
    if (c.live || c.closed) fs.writeFileSync(path.join(projects, `${sid(i)}.jsonl`), JSON.stringify({ type: 'agent-name', agentName: c.id, sessionId: sid(i) }) + '\n');
    const queued = c.old ? { _queuedAt: Date.now() - 10 * 60_000 } : {};
    fs.writeFileSync(path.join(inbox, `${c.id}.json`), JSON.stringify({ name: c.id, surface: 'glass', ...c.body, ...queued }, null, 2) + '\n');
  });

  /* The framework folder, with one plugin of the operator's own. */
  for (const [dir, name] of [['aios', 'aios'], ['custom/anything', 'mine']]) {
    fs.mkdirSync(path.join(tmp, 'aios', 'plugins', dir, '.claude-plugin'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'aios', 'plugins', dir, '.claude-plugin', 'plugin.json'), JSON.stringify({ name }));
  }

  const typed = new Map<string, string>();         // terminal → every text typed into it
  const terminal = (name: string, i: number): unknown => ({
    name, processId: Promise.resolve(i < 0 ? undefined : shellOf(i)), creationOptions: {}, show: () => { /* */ }, dispose: () => { /* */ },
    sendText: (text: string) => {
      typed.set(name, (typed.get(name) ?? '') + text);
      /* the "session" records what it received, so the bus sees its message arrive and is done with it */
      if (i >= 0 && text) fs.appendFileSync(path.join(projects, `${sid(i)}.jsonl`), JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), message: { role: 'user', content: text } }) + '\n');
    },
  });
  const any = anything();
  const Uri = { file: (p: string) => ({ fsPath: p, path: p, scheme: 'file', toString: () => `file://${p}` }), joinPath: (u: { fsPath: string }, ...s: string[]) => Uri.file(path.join(u.fsPath, ...s)) };
  const settings = { get: (_k: string, d?: unknown) => d, inspect: () => undefined, has: () => false, update: () => Promise.resolve() };
  const vscode = over(any, {
    Uri,
    window: over(any, {
      terminals: CASES.map((c, i) => ({ c, i })).filter(({ c }) => c.live).map(({ c, i }) => terminal(c.id, i)),
      createTerminal: (o: { name: string }) => terminal(o.name, -1),
    }),
    workspace: over(any, { getConfiguration: () => settings, workspaceFolders: undefined }),
  });

  const Module = require('module') as { _load(r: string, p: unknown, m: boolean): unknown };
  const origLoad = Module._load;
  const origInterval = global.setInterval;
  const intervals: ReturnType<typeof setInterval>[] = [];
  Module._load = function (this: unknown, r: string, p: unknown, m: boolean) { return r === 'vscode' ? vscode : origLoad.call(this, r, p, m); } as typeof Module._load;
  (global as { setInterval: unknown }).setInterval = ((fn: () => void, ms: number) => { const t = origInterval(fn, ms).unref(); intervals.push(t); return t; }) as typeof setInterval;
  const subscriptions: { dispose?: () => unknown }[] = [];
  try {
    const running = require('../agents/running') as Record<string, unknown>;
    running.listRunningAgents = () => Promise.resolve(CASES.map((c, i) => ({ live: c.live, name: c.id, pid: pidOf(i), status: 'idle', sessionId: sid(i), cwd: '', spawned: true })).filter((a) => a.live));
    const table = require('../agents/ppidTable') as Record<string, unknown>;
    const ppids = new Map(CASES.map((_c, i) => [pidOf(i), shellOf(i)]));
    table.readPpidTable = () => Promise.resolve(ppids);
    table.ppidTable = () => Promise.resolve(ppids);
    const ext = require('../extension') as { activate(c: unknown): void };
    ext.activate({
      subscriptions, extensionUri: Uri.file(process.cwd()), extensionPath: process.cwd(), extension: { packageJSON: { version: '0.0.0-test' } },
      globalState: { get: (_k: string, d?: unknown) => d, update: () => Promise.resolve(), keys: () => [] },
      workspaceState: { get: (_k: string, d?: unknown) => d, update: () => Promise.resolve(), keys: () => [] },
      globalStorageUri: Uri.file(path.join(tmp, 'storage')),
    });
  } finally {
    Module._load = origLoad;
    (global as { setInterval: unknown }).setInterval = origInterval;
  }

  const file = (c: Case, ext: string): string => path.join(inbox, `${c.id}.json${ext}`);
  const settled = (c: Case): boolean => fs.existsSync(file(c, '.undelivered')) || (!fs.existsSync(file(c, '')) && !fs.existsSync(file(c, '.holding')));
  for (let i = 0; i < 300 && !CASES.every(settled); i++) await new Promise((r) => setTimeout(r, 100));
  await new Promise((r) => setTimeout(r, 300));    // a new terminal's line is typed just after its request is done

  for (const c of CASES) {
    assert.ok(settled(c), `${c.id}: finished`);
    if (c.refused) {
      assert.equal(typed.get(c.id), undefined, `${c.id}: nothing typed, nothing started`);
      const reason = String((JSON.parse(fs.readFileSync(file(c, '.undelivered'), 'utf8'))._undelivered as { reason?: string }).reason);
      if (typeof c.refused === 'string') assert.ok(reason.includes(`starts with the command "${c.refused}", and the session bus passes on only`), `${c.id}: ${reason}`);
      else assert.match(reason, /refused.*starts with "!".*never typed as a shell command/, `${c.id}: ${reason}`);
    } else {
      assert.ok(typed.get(c.id), `${c.id}: delivered`);
      assert.equal(fs.existsSync(file(c, '.undelivered')), false, `${c.id}: no dead letter`);
    }
  }
  assert.equal(typed.get('ok-send-cmd'), '/aios:close-session --auto');
  assert.equal(typed.get('ok-send-plugin'), '/mine:money now');
  assert.equal(typed.get('ok-send-path'), '/home/x/file.md read this');
  assert.equal(typed.get('ok-send'), 'Done! Now run the tests, please');
  const pointer = /^Read (.+?) and follow the full instructions/.exec(typed.get('ok-send-lines') ?? '');
  assert.ok(pointer, 'a multi-line message is typed as the line naming its file');
  assert.equal(fs.readFileSync(pointer![1], 'utf8'), 'hello\n! touch x', 'and the file holds it whole');

  for (const s of subscriptions) { try { s.dispose?.(); } catch { /* the stub */ } }
  for (const t of intervals) clearInterval(t);
  fs.rmSync(tmp, { recursive: true, force: true });
});
