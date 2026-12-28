/**
 * aios-app#433, run for real: the REAL `activate()` drains a throwaway inbox while each "session" is a prompt box drawn on a
 * terminal of this test. The editor, the session registry and the process table are stubbed; nothing is typed anywhere else.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

/** An editor that answers anything (as in busText.integration.test.ts). */
function anything(): unknown {
  const p: unknown = new Proxy(function () { /* stub */ }, {
    get: (_t, k) => {
      if (k === 'then') return (ok?: (v: unknown) => unknown) => Promise.resolve(undefined).then(ok);
      if (k === 'catch' || k === 'finally') return () => Promise.resolve(undefined);
      if (k === Symbol.toPrimitive || k === 'toString') return () => '';
      if (k === Symbol.iterator) return function* () { /* empty */ };
      return p;
    },
    set: () => true, apply: () => p, construct: () => p as object,
  });
  return p;
}
const over = (base: unknown, own: Record<string, unknown>): unknown => new Proxy(base as object, { get: (t, k) => (typeof k === 'string' && k in own ? own[k] : Reflect.get(t, k)) });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const RULE = '─'.repeat(80);

test('a message waits for the box, for the operator where the box is out of sight, and a lost Enter is one delivery', { timeout: 120_000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'boxwait-int-'));
  const projects = path.join(tmp, 'claude', 'projects', 'p'), inbox = path.join(tmp, '.aios', 'spawn-inbox');
  fs.mkdirSync(inbox, { recursive: true }); fs.mkdirSync(projects, { recursive: true }); fs.mkdirSync(path.join(tmp, 'aios'), { recursive: true });
  process.env.HOME = tmp; process.env.USERPROFILE = tmp; process.env.CLAUDE_CONFIG_DIR = path.join(tmp, 'claude');
  delete process.env.AIOS_BUS_DIR; delete process.env.AIOS_BUS_DISABLED;
  assert.equal(os.homedir(), tmp, 'the home folder is the throwaway one');

  const any = anything();
  const Uri = { file: (p: string) => ({ fsPath: p, path: p, scheme: 'file', toString: () => `file://${p}` }), joinPath: (u: { fsPath: string }, ...s: string[]) => Uri.file(path.join(u.fsPath, ...s)) };

  /** A session: its box, what it was sent, and the output a terminal passes on. */
  class Session {
    box = ''; got: string[] = []; loseEnter = false; entersOnly = 0; sentAt = 0; onLate: ((land: () => void) => void) | undefined;
    private out: string[] = []; private wake: (() => void) | undefined;
    readonly pid: number; readonly shell: number; readonly sid: string;
    readonly terminal: { name: string; processId: Promise<number>; creationOptions: object; show(): void; dispose(): void; sendText(t: string, nl?: boolean): void };
    constructor(readonly name: string, i: number, readonly seen: boolean) {
      this.pid = 4_200_000 + i; this.shell = 4_300_000 + i; this.sid = `0b5c2a4e-2222-4222-8333-${String(i).padStart(12, '0')}`;
      this.record({ type: 'agent-name', agentName: name, sessionId: this.sid });
      this.terminal = { name, processId: Promise.resolve(this.shell), creationOptions: {}, show: () => { /* */ }, dispose: () => { /* */ },
        sendText: (t, nl = true) => { if (!t && nl) this.entersOnly++; this.set(this.box + t); if (nl) this.enter(); } };
      this.draw();
    }
    record(o: object): void { fs.appendFileSync(path.join(projects, `${this.sid}.jsonl`), JSON.stringify(o) + '\n'); }
    set(text: string): void { this.box = text; this.draw(); }
    enter(): void {
      if (this.loseEnter) { this.loseEnter = false; return; }
      if (this.box) {
        const rec = { type: 'user', timestamp: new Date().toISOString(), message: { role: 'user', content: this.box } };
        this.got.push(this.box); this.sentAt = Date.now();
        if (this.onLate) this.onLate(() => this.record(rec)); else this.record(rec);
      }
      this.set('');
    }
    draw(): void { this.out.push(`\x1b[2J\x1b[H⏺ ok\r\n\r\n${RULE}\r\n❯ ${this.box}\r\n${RULE}\r\n  ⏵⏵ auto mode on`); this.wake?.(); }
    execution = { commandLine: { value: 'claude --name x' }, read: () => this.stream() };
    private async *stream(): AsyncGenerator<string> { for (;;) { while (this.out.length) yield this.out.shift() as string; await new Promise<void>((r) => { this.wake = r; }); } }
  }
  const [draft, lost, unseen, left, right, late, race] = [['draft', true], ['lost', true], ['unseen', false], ['left', true], ['right', true], ['late', true], ['race', true]].map(([n, s], i) => new Session(n as string, i, s as boolean));
  const all = [draft, lost, unseen, left, right, late, race];
  draft.set('half a prompt'); left.set('mine'); right.set('mine'); lost.loseEnter = true;
  const file = (name: string): string => path.join(inbox, name + '.json');
  const drop = (name: string, to: Session, prompt: string, extra: object = {}): void => fs.writeFileSync(file(name), JSON.stringify({ action: 'send', name: to.name, from: 'lead', surface: 'glass', prompt, ...extra }));
  const tell = (...names: string[]): void => { for (const n of names) for (const f of created) f(Uri.file(file(n))); };

  const created: Array<(u: object) => void> = [];   // the editor's file watcher
  const window: Record<string, unknown> = {
    terminals: all.map((s) => s.terminal), state: { focused: true }, activeTerminal: unseen.terminal,
    onDidStartTerminalShellExecution: (f: (e: object) => void) => { for (const s of all) if (s.seen) f({ terminal: s.terminal, execution: s.execution }); return { dispose: () => { /* */ } }; },
    onDidEndTerminalShellExecution: () => ({ dispose: () => { /* */ } }),
  };
  const settings = { get: (_k: string, d?: unknown) => d, inspect: () => undefined, has: () => false, update: () => Promise.resolve() };
  const vscode = over(any, { Uri, window: over(any, window), workspace: over(any, { getConfiguration: () => settings, workspaceFolders: undefined,
    createFileSystemWatcher: () => ({ onDidCreate: (f: (u: object) => void) => { created.push(f); }, onDidChange: () => { /* */ }, onDidDelete: () => { /* */ }, dispose: () => { /* */ } }) }) });

  drop('one', draft, 'message one'); drop('two', lost, 'message two'); drop('three', unseen, 'message three'); drop('four', late, 'message four'); drop('five', race, 'message five');
  /* Two messages that arrive, but whose record comes after the 20 seconds Glass watches for it, while the time to give up is near. */
  const BUDGET = 25_000, timings = (require('@the-aios/surface-core/sendQueue') as { TIMINGS: { MAX_HOLD_MS: number } }).TIMINGS, usual = timings.MAX_HOLD_MS;
  timings.MAX_HOLD_MS = BUDGET;
  late.onLate = (land) => { setTimeout(() => late.set('my own words'), 3000); setTimeout(land, 22_000); };
  let raceLands: () => void = () => { /* not typed yet */ };
  race.onLate = (land) => { raceLands = land; };
  const Module = require('module') as { _load(r: string, p: unknown, m: boolean): unknown };
  const origLoad = Module._load, origInterval = global.setInterval;
  const intervals: ReturnType<typeof setInterval>[] = [], subscriptions: { dispose?: () => unknown }[] = [];
  Module._load = function (this: unknown, r: string, p: unknown, m: boolean) { return r === 'vscode' ? vscode : origLoad.call(this, r, p, m); } as typeof Module._load;
  (global as { setInterval: unknown }).setInterval = ((fn: () => void, ms: number) => { const t = origInterval(fn, ms).unref(); intervals.push(t); return t; }) as typeof setInterval;
  const until = async (what: string, f: () => boolean, ms = 40_000): Promise<void> => { const end = Date.now() + ms; while (!f()) { assert.ok(Date.now() < end, `in time: ${what}`); await sleep(100); } };
  try {
    (require('../agents/running') as Record<string, unknown>).listRunningAgents = () => Promise.resolve(all.map((s) => ({ name: s.name, pid: s.pid, status: 'idle', sessionId: s.sid, cwd: '', spawned: true })));
    const table = require('../agents/ppidTable') as Record<string, unknown>;
    const ppids = new Map(all.map((s) => [s.pid, s.shell]));
    /* Read fresh right before typing: `race` is about to be typed again when its record lands and its box fills, with the time up. */
    table.readPpidTable = async () => {
      if (race.sentAt && Date.now() - race.sentAt > 19_000 && !race.box) { while (Date.now() - race.sentAt < BUDGET + 500) await sleep(100); raceLands(); race.set('my own words'); await sleep(400); }
      return ppids;
    };
    table.ppidTable = () => Promise.resolve(ppids);
    const memory = { get: (_k: string, d?: unknown) => d, update: () => Promise.resolve(), keys: () => [] };
    (require('../extension') as { activate(c: unknown): void }).activate({ subscriptions, extensionUri: Uri.file(process.cwd()), extensionPath: process.cwd(),
      extension: { packageJSON: { version: '0.0.0-test' } }, globalState: memory, workspaceState: memory, globalStorageUri: Uri.file(path.join(tmp, 'storage')) });
  } finally { Module._load = origLoad; (global as { setInterval: unknown }).setInterval = origInterval; }

  try {
    await sleep(11_000);   // past the moment a changed box counts as a key just pressed
    assert.deepEqual([draft.box, draft.got], ['half a prompt', []], 'text in the box: left as it is, nothing typed');
    assert.deepEqual([unseen.box, unseen.got], ['', []], 'box out of sight: nothing typed while the operator is at that terminal');
    draft.set(''); window.activeTerminal = draft.terminal;
    await until('the box is empty', () => draft.got.length > 0);
    await until('the operator is elsewhere', () => unseen.got.length > 0);
    assert.match(draft.got[0], /message one$/); assert.match(unseen.got[0], /message three$/);

    await until('the lost Enter', () => lost.got.length > 0);
    assert.equal(lost.got.length, 1);
    assert.equal(lost.got[0].split('message two').length, 2, 'typed once, not twice');

    /* aios-glass#99: two messages replaced at the same moment, each archived with the name of its own replacement. */
    drop('left-1', left, 'old'); drop('right-1', right, 'old'); tell('left-1', 'right-1');
    await until('both are held', () => ['left-1', 'right-1'].every((n) => fs.existsSync(file(n) + '.holding')));
    drop('left-2', left, 'new', { replaces: 'left-1.json' }); drop('right-2', right, 'new', { replaces: 'right-1.json' }); tell('left-2', 'right-2');
    const archive = path.join(inbox, '_archive');
    const archived = (): Record<string, string> => Object.fromEntries((fs.existsSync(archive) ? fs.readdirSync(archive) : []).filter((n) => /^(left|right)-1/.test(n)).map((n) => [n.split('-')[0], JSON.stringify(JSON.parse(fs.readFileSync(path.join(archive, n), 'utf8'))._superseded)]));
    await until('both are archived', () => Object.keys(archived()).length === 2);
    assert.match(archived().left, /left-2\.json/); assert.match(archived().right, /right-2\.json/);
    assert.deepEqual([left.got, right.got], [[], []]);

    /* A message that arrived is never reported as undelivered, whatever the box holds by then. */
    await until('both were typed, and the time to give up has passed', () => late.sentAt > 0 && race.sentAt > 0 && Date.now() - Math.max(late.sentAt, race.sentAt) > BUDGET + 3500);
    for (const [name, s] of [['four', late], ['five', race]] as const) {
      assert.deepEqual([s.got.length, s.box], [1, 'my own words'], `${name}: typed once, and the text in the box is untouched`);
      assert.deepEqual(fs.readdirSync(inbox).filter((f) => f.startsWith(`${name}.json`)), [], `${name}: delivered, so nothing is left on disk`);
    }
  } finally {
    timings.MAX_HOLD_MS = usual;
    for (const s of subscriptions) { try { s.dispose?.(); } catch { /* the stub */ } }
    for (const t of intervals) clearInterval(t);
    fs.rmSync(tmp, { recursive: true, force: true });
    setTimeout(() => process.exit(process.exitCode ?? 0), 500).unref();
  }
});
