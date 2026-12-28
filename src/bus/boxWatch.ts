/**
 * What Claude Code's prompt box holds, for each of this window's terminals (aios-app#433).
 *
 * An editor does not show an extension what is on a terminal's screen. Since VS Code 1.93 it does pass on what a command writes,
 * when shell integration is on. So the output of a command that starts a session is fed to a terminal of our own that nobody
 * sees (@xterm/headless), and the box is read from that one with the shared reader.
 *
 * The editor does not say how wide or tall its terminal is either. Ours is larger than any real one: Claude Code breaks its lines
 * itself, so a larger screen holds the same rows (measured on 2.1.358 at 100x50, resized to 140x40, against 500x50 and
 * 1000x200). A smaller one would break them again, and reads `unknown`.
 *
 * Only output seen from its start can be read: after a window reload there is none, and `look` returns undefined.
 */
import * as vscode from 'vscode';
import { readPromptBox, type ScreenBuffer } from '@the-aios/surface-core/promptBox';
import type { BoxLook } from '../core/sendGate';
import { log } from '../log';

const COLS = 500, ROWS = 200, SAMPLE_MS = 250;

interface Headless { readonly buffer: { readonly active: ScreenBuffer }; write(data: string, done?: () => void): void; dispose(): void }
type HeadlessCtor = new (o: { cols: number; rows: number; scrollback: number; allowProposedApi: boolean }) => Headless;

/** The part of the 1.93 API used here; Glass still runs on 1.85, whose types do not have it. */
interface Execution { readonly commandLine: { readonly value: string }; read(): AsyncIterable<string> }
type OnExecution = vscode.Event<{ readonly terminal: vscode.Terminal; readonly execution: Execution }>;

/** Does this command line start a session? `claude` or `spawn` as a word of its own, or the command set in Glass's settings.
 *  A missed one is read as "cannot see the box"; one too many costs a little memory. */
export function startsSession(commandLine: string, claudeCommand: string): boolean {
  const own = claudeCommand.trim();
  return /(^|[\s;&|("'\\/])(claude|spawn)(\.exe|\.cmd|\.ps1)?(?=$|[\s;&|)"'])/i.test(commandLine) || (!!own && own !== 'claude' && commandLine.includes(own));
}

/** One terminal's screen, as the output so far draws it. */
export class ScreenReader {
  private readonly term: Headless;
  private last: BoxLook = { state: 'unknown', text: '', changedAt: 0 };
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(Terminal: HeadlessCtor, private readonly now: () => number = Date.now) {
    this.term = new Terminal({ cols: COLS, rows: ROWS, scrollback: 0, allowProposedApi: true });
    this.last.changedAt = this.now();
  }
  write(data: string): void {
    this.term.write(data);
    this.timer ??= setTimeout(() => { this.timer = undefined; void this.look(); }, SAMPLE_MS);
  }
  /** Read the box after everything written so far is drawn. */
  async look(): Promise<BoxLook> {
    await new Promise<void>((done) => this.term.write('', done));
    const seen = readPromptBox(this.term.buffer.active, ROWS);
    if (seen.state !== this.last.state || seen.text !== this.last.text) this.last = { ...seen, changedAt: this.now() };
    return { ...this.last };
  }
  dispose(): void { clearTimeout(this.timer); this.term.dispose(); }
}

const readers = new Map<vscode.Terminal, { reader: ScreenReader; execution: Execution }>();

/** What this terminal's box holds, or undefined when Glass cannot see it. */
export async function lookAtBox(t: vscode.Terminal): Promise<BoxLook | undefined> {
  return readers.get(t)?.reader.look();
}

/** Start reading. Does nothing in an editor without the API: every look is then undefined. */
export function watchBoxes(ctx: vscode.ExtensionContext, claudeCommand: () => string): void {
  const w = vscode.window as unknown as { onDidStartTerminalShellExecution?: OnExecution; onDidEndTerminalShellExecution?: OnExecution };
  if (typeof w.onDidStartTerminalShellExecution !== 'function' || typeof w.onDidEndTerminalShellExecution !== 'function') {
    log('bus: this editor does not pass on terminal output (VS Code 1.93 does); a message waits while you are at its terminal');
    return;
  }
  const drop = (t: vscode.Terminal, execution?: Execution): void => {
    const r = readers.get(t);
    if (!r || (execution && r.execution !== execution)) return;
    readers.delete(t);
    r.reader.dispose();
  };
  ctx.subscriptions.push(
    w.onDidStartTerminalShellExecution(({ terminal, execution }) => {
      drop(terminal);
      if (!startsSession(execution.commandLine.value, claudeCommand())) return;
      void (async () => {
        try {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { Terminal } = require('@xterm/headless') as { Terminal: HeadlessCtor };   // loaded with the first session, not with Glass
          const reader = new ScreenReader(Terminal);
          readers.set(terminal, { reader, execution });
          for await (const data of execution.read()) { if (readers.get(terminal)?.execution !== execution) return; reader.write(data); }
        } catch (e) { log(`bus: a terminal's output could not be read: ${(e as Error).message}`); }
        drop(terminal, execution);
      })();
    }),
    w.onDidEndTerminalShellExecution(({ terminal, execution }) => drop(terminal, execution)),
    vscode.window.onDidCloseTerminal((t) => drop(t)),
    { dispose: () => { for (const t of [...readers.keys()]) drop(t); } },
  );
}
