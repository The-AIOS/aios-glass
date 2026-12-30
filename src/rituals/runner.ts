import { ResumeIndex } from '../agents/resumeIndex';
import { refuseTyping } from '../core/typeGuard';
import { resolveBash } from '../home/resolveBash';
import { accountsChanged } from '../home/config';
import * as vscode from 'vscode';
import { AiosCommand, discoverCommands, expandHome, resolveCommandsDir, configuredFrameworkPath } from '../aios/commands';
import { machineClaudeCommand } from '../aios/frameworkSetting';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { execFile } from 'child_process';
import { claudeConfigDir, claudeJsonPath, swapMarkerPath } from '../agents/claudeDir';
import { listRunningAgents, listOperatorSessions } from '../agents/running';
import { processStartMs } from '../agents/procStart';
import { killPlan, killLeftOpen, noteTab, pruneLedger, renamedTabs, retitleTab, tabsLeftBy, bindingsToRecord, needsFreshRead, type Candidate, type KillOutcome, type TabLedger } from './endedTabs';
import { needsPointer, pointerText, byteLength, isStalePayload, hasControlChar } from '@the-aios/surface-core/busPayload';
import { recordTyped } from '../bus/busSent';
import { discoverAgents, iconForAgent } from '../agents/agents';
import { primaryName } from '../home/vault';
import { swallow, log } from '../log';
import { askSessionName, identityNamesIn } from '@the-aios/surface-core/sessionName';
import { writeHandoffFile } from '../bus/handoffDir';   // aios#231: one private folder per handed-over file
import { addDirFlag, inheritModelFlag } from '../bus/wrapperCaps';
import { askCmd, resumeCmd, healthHelpCmd, sessionLine, taskTransport, type TaskTransport } from '../bus/launchCmd';
import { latestAgentName, pickResume, staleResumeName } from '@the-aios/surface-core/resumeTarget';
import { getSessionNotes, harvestSessionNotes } from '../agents/sessionNotes';
import { t } from '../i18n';
import { nameStartedBy, heldElsewhere } from '@the-aios/surface-core/nameHolder';
import { spawnModelFlag } from '../core/workerModel';
import { quoteFor, spawnOption, splitsAsNativeArg, type TypedShell } from '../core/spawnShell';
import { glassTerminalShell, recordedDialect, type GlassTerminalShell } from '../core/terminalShell';
import { sessionTerminalEnv } from '../core/terminalEnv';
import { matchTerminal, type TerminalRef, ancestorsOf } from './terminalMatch';
import { ppidTable, readPpidTable, readTtyTable, invalidatePpidTable, primePpidTable } from '../agents/ppidTable';

/**
 * The core "glass" mechanic: a click launches an existing AIOS command via
 * native Claude. We trigger the engine; we never reimplement it.
 *
 * Terminal model:
 *  - In-session actions (commands, skills) honor `aiosGlass.terminalMode`:
 *      · ask    → pick a terminal each time (existing ones, or a new one)
 *      · active → use the focused terminal (assumed to have a live Claude)
 *    A NEW terminal runs `claude "/slash"`; an EXISTING/active terminal gets
 *    the bare `/slash` typed into the Claude session already running there.
 *  - Always-new actions (spawn agent, spawn worker, resume, builder, auth)
 *    always open a fresh terminal and run the full shell command.
 */

const TERM_NAME = 'AIOS · Claude';

function frameworkRoot(): string | undefined {
  const dir = resolveCommandsDir();
  if (dir) return path.resolve(dir, '..', '..', '..');
  const configured = configuredFrameworkPath();
  return configured ? expandHome(configured) : undefined;
}

/**
 * Per-action terminal styling. `icon` is a codicon id (or our contributed
 * `aios-mark`); `color` is a `terminal.ansi*` ThemeColor id — VS Code only
 * allows terminal tab colors from the ANSI palette, not arbitrary hex, so the
 * brand palette lives in the Home webview (the status dots) while terminal
 * tabs get a recognizable-but-themed tint per action type.
 */
export interface TermStyle { name?: string; icon?: string; color?: string; }

function newTerminal(style?: TermStyle): vscode.Terminal {
  /* The shell is Glass's decision, not the default profile's alone (core/terminalShell, aios-glass#62):
     a default whose dialect Glass knows is kept; any other (Command Prompt, fish…) is replaced by a
     pinned shell, so the line typed below is read by the shell it was spelled for. */
  const sh = glassShell();
  return vscode.window.createTerminal({
    name: style?.name || TERM_NAME,
    shellPath: sh.pinned,
    cwd: frameworkRoot(),
    iconPath: style?.icon ? new vscode.ThemeIcon(style.icon) : undefined,
    color: style?.color ? new vscode.ThemeColor(style.color) : undefined,
    // Env for every Glass-created terminal (covers ALL launch paths — rituals, skills,
    // primary, resume, commands, spawn — since they all route through here):
    //  • AIOS_GLASS_TERM — marks it so the shell `spawn` wrapper boots the worker IN-PLACE
    //    (in-shell) rather than osascript-driving the palette (a redundant terminal + leaked
    //    keystrokes). Needed because a Glass terminal INHERITS $CLAUDECODE when the IDE was
    //    launched from a Claude session, so the wrapper's $CLAUDECODE check alone can't tell
    //    "Glass-made" from "a real Claude session" — this marker does.
    //  • CLAUDE_CODE_CHILD_SESSION and CLAUDE_AGENT_NAME: null — CLEAR what the IDE inherited from a
    //    Claude session. Left set, the marker turns OFF transcript saving AND the session registry, which
    //    makes a session invisible to the Running card and non-resumable (core/terminalEnv, aios-glass#70).
    // (2026-07-23)
    env: sessionTerminalEnv(sh.dialect),   // records the dialect of the shell it runs, read back by every line typed into it later
  });
}

export function claudeBin(): string {
  return machineClaudeCommand(vscode.workspace.getConfiguration('aiosGlass').inspect<string>('claudeCommand'));   // user settings only
}

/* Every line Glass types goes into a terminal that runs zsh/bash, or PowerShell on Windows, and the
   two quote differently (core/spawnShell). The dialect is the one of the shell newTerminal opens
   (core/terminalShell): Git Bash reads POSIX quoting, and a default Glass cannot speak is replaced by
   one it can (aios-glass#62). Read per line, so a profile changed in Settings applies to the next
   terminal. */
function glassShell(): GlassTerminalShell {
  return glassTerminalShell(process.platform, vscode.env.shell, process.env, fs.existsSync);
}
function typedShell(): TypedShell {
  return glassShell().dialect;
}

function shellQuote(s: string): string {
  return quoteFor(s, typedShell());
}

/** Resolve the target terminal for an in-session action (ask/active). `style`
 *  names/icons a NEW terminal if one is created (existing terminals keep theirs). */
async function pickTarget(style?: TermStyle): Promise<{ terminal: vscode.Terminal; isNew: boolean } | undefined> {
  const mode = vscode.workspace.getConfiguration('aiosGlass').get<string>('terminalMode', 'auto');

  // auto (default) — smart-route with NO prompt: prefer the focused Claude, else
  // the sole live Claude session, else a fresh terminal. Only ambiguity (0 or 2+
  // live sessions and no focused one) opens a new terminal — never a wrong guess.
  if (mode === 'auto') {
    const active = vscode.window.activeTerminal;
    if (active && await terminalHasClaude(active)) return { terminal: active, isNew: false };
    const claudeTerms: vscode.Terminal[] = [];
    for (const term of vscode.window.terminals) { if (await terminalHasClaude(term)) claudeTerms.push(term); }
    if (claudeTerms.length === 1) return { terminal: claudeTerms[0], isNew: false };
    return { terminal: newTerminal(style), isNew: true };
  }

  if (mode === 'active') {
    const t = vscode.window.activeTerminal;
    return t ? { terminal: t, isNew: false } : { terminal: newTerminal(style), isNew: true };
  }

  // ask
  const NEW = '＋ ' + t('New terminal');
  const names = vscode.window.terminals.map((term) => term.name);
  const choice = await vscode.window.showQuickPick([NEW, ...names], {
    title: t('Run in…'), placeHolder: t('Pick a terminal')
  });
  if (choice === undefined) return undefined;
  if (choice === NEW) return { terminal: newTerminal(style), isNew: true };
  const existing = vscode.window.terminals.find((t) => t.name === choice);
  return existing ? { terminal: existing, isNew: false } : { terminal: newTerminal(style), isNew: true };
}

/**
 * Run a slash command in-session. A new terminal (or an existing one with no
 * live Claude) launches `claude "/slash"`; an existing terminal that already
 * has a Claude session gets the bare `/slash` typed into it. We detect a live
 * Claude by scanning the terminal's shell process tree.
 */
/**
 * Nothing Glass types into a terminal carries a control character (core/busPayload CONTROL_CHAR):
 * the line editor acts on it as a key, whatever the quoting, so a value read from a note, the
 * registry or USER.md could otherwise end the line and start another. Refused, logged and shown.
 */
const untypable = (text: string, what: string): boolean =>
  refuseTyping(text, what, (line, notice) => { log(line); void vscode.window.showErrorMessage(notice); });

/** A worker's name as the spawn wrapper accepts it. Anything else is refused before it is typed. */
const WORKER_NAME = /^[A-Za-z0-9_][A-Za-z0-9_-]*$/;   // never a leading '-': the wrapper refuses it, and a shell reads it as an option

/** The dialect of a terminal's shell, as Glass recorded it when it opened the terminal (newTerminal). Undefined for a
 *  terminal Glass did not open; on macOS and Linux every terminal is taken as POSIX, as before. */
function terminalDialect(term: vscode.Terminal): TypedShell | undefined {
  const d = recordedDialect((term.creationOptions as vscode.TerminalOptions)?.env ?? undefined);
  return d ?? (process.platform === 'win32' ? undefined : 'posix');
}

async function runInSession(slash: string, style?: TermStyle): Promise<void> {
  if (untypable(slash, 'the command')) return;
  let target = await pickTarget(style);
  if (!target) return;
  target.terminal.show();
  const hasClaude = target.isNew ? false : await terminalHasClaude(target.terminal);
  if (hasClaude) {
    target.terminal.sendText(slash);
    return;
  }
  /* A shell line goes only into a shell whose dialect is known (aios-glass#62), and it is spelled for THAT shell: the
     dialect Glass recorded when it opened the terminal, not today's default (from the review). On Windows a terminal
     Glass did not open can be Command Prompt, which reads none of the quoting below, so the line opens a Glass
     terminal of its own instead. */
  if (!target.isNew && terminalDialect(target.terminal) === undefined) {
    log(`run '${slash}': the chosen terminal was not opened by Glass, so its shell is unknown; opening a Glass terminal for it`);
    target = { terminal: newTerminal(style), isNew: true };
    target.terminal.show();
  }
  const dialect = terminalDialect(target.terminal) ?? typedShell();
  // New Claude session. Name it (--name) when the style carries a clean session
  // token, so the session shows correctly in Glass's running list — session name
  // = terminal name. (No --remote-control: governed globally by settings.json.)
  const n = style?.name;
  // A *new* terminal was already named at creation. When we're reusing an
  // existing (Claude-less) terminal, rename its tab to match — we just show()'d
  // it so it's the active terminal, which is what renameWithArg acts on.
  if (!target.isNew && n) {
    try { await vscode.commands.executeCommand('workbench.action.terminal.renameWithArg', { name: n }); afterOwnRename(target.terminal); } catch { /* command unavailable — best effort */ }
  }
  /* Text this shell would split on its way to `claude` goes by file (bus/launchCmd sessionLine, aios-glass#72). */
  let line: string;
  try { line = sessionLine(claudeBin(), n, slash, dialect, process.platform, writeHandoffFile); }
  catch (e) {
    void vscode.window.showErrorMessage(`AIOS Glass: could not write the command to a private file, so nothing was started: ${(e as Error).message}`);
    log(`run: ABORTED — the command file was not written safely (${(e as Error).message}); typing it inline is not an option`);
    return;
  }
  if (await nameHeld(line)) return;
  target.terminal.sendText(line);
}

/** True if a `claude` process is a descendant of the terminal's shell. */
export async function terminalHasClaude(terminal: vscode.Terminal): Promise<boolean> {
  const shellPid = await terminal.processId;
  if (!shellPid) return false;
  return new Promise((resolve) => {
    execFile('ps', ['-axo', 'pid=,ppid=,command='], { timeout: 5000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
      if (err || !stdout) return resolve(false);
      const childrenOf = new Map<number, number[]>();
      const exeOf = new Map<number, string>();
      for (const line of stdout.split('\n')) {
        const m = line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/);
        if (!m) continue;
        const pid = Number(m[1]);
        const ppid = Number(m[2]);
        exeOf.set(pid, m[3].split(/\s+/)[0]);
        if (!childrenOf.has(ppid)) childrenOf.set(ppid, []);
        childrenOf.get(ppid)!.push(pid);
      }
      // Check the shell process itself, then walk its descendants.
      if (path.basename(exeOf.get(shellPid) ?? '') === 'claude') return resolve(true);
      const stack = [shellPid];
      const seen = new Set<number>();
      while (stack.length) {
        const cur = stack.pop()!;
        if (seen.has(cur)) continue;
        seen.add(cur);
        for (const child of childrenOf.get(cur) ?? []) {
          if (path.basename(exeOf.get(child) ?? '') === 'claude') return resolve(true);
          stack.push(child);
        }
      }
      resolve(false);
    });
  });
}

/** Run a full shell command line in a fresh terminal (always-new actions). */
/** False when the line is refused (it holds a control character): nothing was typed. */
function runNew(cmdline: string, style?: TermStyle, session?: string): boolean {
  if (untypable(cmdline, 'the command line')) return false;
  void (async () => {
    if (await nameHeld(cmdline)) return;
    const term = newTerminal(style);
    term.show();
    term.sendText(cmdline);
    // The terminal was made for this session: note it now, before the session reaches the registry.
    if (session) { const sp = await term.processId; if (sp) rememberTab(sp, { name: session, tabName: term.name }); }
  })().catch((e) => swallow('runNew', e));
  return true;
}

// ── Which session each terminal last held (rituals/endedTabs) ─────────────────────────────
// Kept per window (workspaceState), so it survives a window reload when the terminals and their
// shell pids survive it too. Pruned to the open terminals whenever one closes.
const TAB_LEDGER_KEY = 'aiosGlass.tabLedger';
let tabLedger: TabLedger = {};
let tabLedgerStore: vscode.Memento | undefined;

function saveTabLedger(next: TabLedger): void {
  if (next === tabLedger) return;
  tabLedger = next;
  void tabLedgerStore?.update(TAB_LEDGER_KEY, next);
}
function rememberTab(shellPid: number, note: { name: string; sessionId?: string; tabName?: string }): void {
  // The shell's start time goes with the note, so a pid recycled by a later shell is not this one.
  void processStartMs(shellPid)
    .then((shellStart) => saveTabLedger(noteTab(tabLedger, shellPid, { ...note, ...(shellStart !== undefined ? { shellStart } : {}) })))
    .catch((e) => swallow('tabLedger', e));
}
/**
 * After Glass renames a tab itself (renameWithArg), record the title the editor now reports, so its
 * own rename is never read as the operator's. Read a moment later: the rename lands asynchronously.
 */
function afterOwnRename(term: vscode.Terminal): void {
  setTimeout(() => {
    void Promise.resolve(term.processId).then((sp) => { if (sp) saveTabLedger(retitleTab(tabLedger, sp, term.name)); }).catch((e: unknown) => swallow('tabLedger', e));
  }, 500);
}
async function openShellPids(): Promise<{ term: vscode.Terminal; shellPid: number }[]> {
  const all = await Promise.all(vscode.window.terminals.map(async (term) => ({ term, shellPid: await term.processId })));
  return all.filter((x): x is { term: vscode.Terminal; shellPid: number } => !!x.shellPid);
}

/**
 * Load the ledger, keep it pruned, and keep it fed — call once from activate().
 * Not pruned at activation: the terminals of a reloaded window come back asynchronously, and a
 * prune against a half-restored list would forget them. A stale entry is harmless meanwhile,
 * because a kill only considers terminals that are open (tabsLeftBy).
 * Fed every few seconds for the live sessions, whether or not the Home view is visible, so a
 * session started in any terminal (one Glass reused, one the operator opened) is known before
 * it ends. On Windows the feed reads a process table cached for up to 15 s (agents/ppidTable):
 * the AIOS App froze on one CIM scan per poll.
 */
export function initTabLedger(ctx: vscode.ExtensionContext): void {
  tabLedgerStore = ctx.workspaceState;
  const stored = ctx.workspaceState.get<TabLedger>(TAB_LEDGER_KEY);
  tabLedger = stored && typeof stored === 'object' ? stored : {};
  const prune = (): void => { invalidatePpidTable(); void openShellPids().then((open) => saveTabLedger(pruneLedger(tabLedger, open.map((o) => o.shellPid)))).catch((e) => swallow('tabLedger', e)); };
  ctx.subscriptions.push(vscode.window.onDidCloseTerminal(prune));
  let busy = false;
  const feed = setInterval(() => {
    if (busy || !vscode.window.terminals.length) return;
    busy = true;
    void listOperatorSessions().then(noteLiveSessions).catch((e) => swallow('tabLedger', e)).finally(() => { busy = false; });
  }, 3000);
  ctx.subscriptions.push({ dispose: () => clearInterval(feed) });
}

/**
 * Note, for every live session, the terminal of this window that holds it (by process ancestry).
 * Called from the Home panel's poll, so a session started in a terminal Glass did not create, or
 * renamed since, is known before it ends. One process-table read per call (on Windows, a cached one).
 */
export async function noteLiveSessions(agents: readonly { name: string; pid: number; sessionId?: string }[]): Promise<void> {
  if (!agents.length || !vscode.window.terminals.length) return;
  const ppidOf = await ppidTable(agents.map((a) => a.pid));
  if (ppidOf.size === 0) return;
  const open = await openShellPids();
  const cands: Candidate[] = [];
  for (const a of agents) {
    if (a.name === '(unnamed)') continue;   // no name to kill it by
    const anc = ancestorsOf(a.pid, ppidOf);
    const hit = open.find((o) => anc.has(o.shellPid));
    if (hit) cands.push({ pid: a.pid, name: a.name, sessionId: a.sessionId, shellPid: hit.shellPid, tabName: hit.term.name });
  }
  /* #63: a new or changed binding is confirmed by a fresh table before it is recorded (bindingsToRecord).
     On macOS and Linux ppidTable is already fresh, so the same table serves. */
  const fresh = process.platform === 'win32' && needsFreshRead(cands, tabLedger) ? await readPpidTable() : ppidOf;
  /* The fresh read becomes the cached table, so a binding it refuted is not offered (and rescanned) again on every tick
     until the old cache expires (from the review). */
  if (fresh !== ppidOf) primePpidTable(fresh);
  for (const c of bindingsToRecord(cands, tabLedger, fresh, ancestorsOf)) rememberTab(c.shellPid, { name: c.name, sessionId: c.sessionId, tabName: c.tabName });
}

/* Issue 95 — never start a second session under a name a live session already holds.
   Two sessions with one name make the bus refuse both, and the copy reruns the startup routine.
   Glass has no tab strip of its own, so every live holder counts: one in a terminal of this
   window is revealed, any other is named, and nothing is started. True when it held. */
async function nameHeld(cmdline: string): Promise<boolean> {
  const name = nameStartedBy(cmdline);
  if (!name) return false;
  const holder = heldElsewhere(name, await listRunningAgents(), new Set());
  if (!holder) return false;
  const term = await findAgentTerminal(holder.name, holder.pid, 'reveal');
  if (term) term.show(false);
  else void vscode.window.showInformationMessage(`AIOS Glass: "${holder.name}" (pid ${holder.pid}) ${t('is already running outside this window, so a second one was not started.')}`);
  return true;
}

// ── In-session actions (ask/active) ───────────────────────────────────────

/** Run an AIOS ritual; prompts for args first if the command declares an argument-hint. */
export async function runRitual(command: AiosCommand): Promise<void> {
  let slash = `/aios:${command.name}`;
  if (command.argumentHint) {
    const arg = await vscode.window.showInputBox({
      title: `/aios:${command.name}`,
      prompt: `${t('Arguments (optional)')} — ${command.argumentHint}`,
      placeHolder: command.argumentHint,
      ignoreFocusOut: true
    });
    if (arg === undefined) return;
    if (arg.trim()) slash += ` ${arg.trim()}`;
  }
  await runInSession(slash, { name: command.name, icon: 'play', color: 'terminal.ansiBlue' });
}

/** Launch /aios:<name> directly (no arg prompt) — used by Home cards. A NEW
 *  terminal+session is named for the command unless the caller overrides `style`. */
export async function launchAios(name: string, args?: string, style?: TermStyle): Promise<void> {
  await runInSession(
    `/aios:${name}${args ? ` ${args}` : ''}`,
    style ?? { name, icon: 'play', color: 'terminal.ansiBlue' }
  );
}

/** Run free-form text in-session (Terminal-Control-aware). Used by "None" /
 *  prompt-style frequent tasks. */
export async function launchInSession(text: string, style?: TermStyle): Promise<void> {
  await runInSession(text, style);
}

/**
 * Invoke a skill in-session. Uses a natural-language instruction (not a raw
 * `/slash`) because slash-skill resolution only happens in the interactive
 * REPL, not from a CLI initial-prompt arg — NL works in both cases.
 */
export async function launchSkill(name: string, context?: string, style?: TermStyle): Promise<void> {
  await runInSession(
    `Use the ${name} skill.${context && context.trim() ? ' ' + context.trim() : ''}`,
    style ?? { name, icon: 'sparkle', color: 'terminal.ansiBlue' }
  );
}

/**
 * Run a slash in the PRIMARY session (/today, /close-day belong to it).
 * Targets the primary's terminal if it's live here; otherwise falls back to the
 * normal Terminal-Control routing (which can start a fresh session).
 */
export async function runInPrimarySession(slash: string): Promise<void> {
  if (untypable(slash, 'the command')) return;
  const name = primaryName();
  if (name) {
    const live = (await listRunningAgents()).find((a) => a.name === name);
    if (live) {
      const t = await findAgentTerminal(name, live.pid);
      if (t) { t.show(); t.sendText(slash); return; }
    }
  }
  await runInSession(slash, { name: slash.replace(/^\/aios:/, '').split(' ')[0], icon: 'play', color: 'terminal.ansiBlue' });
}

/**
 * Run a slash ONLY in an existing live-Claude session — never a new terminal.
 * Used by /close-session: you can't close a session that isn't running. Prefers
 * the active terminal; disambiguates if several Claude sessions are live.
 */
export async function runInActiveClaude(slash: string): Promise<void> {
  if (untypable(slash, 'the command')) return;
  const active = vscode.window.activeTerminal;
  if (active && (await terminalHasClaude(active))) { active.show(); active.sendText(slash); return; }

  const claudeTerms: vscode.Terminal[] = [];
  for (const t of vscode.window.terminals) {
    if (await terminalHasClaude(t)) claudeTerms.push(t);
  }
  if (claudeTerms.length === 1) { claudeTerms[0].show(); claudeTerms[0].sendText(slash); return; }
  if (claudeTerms.length > 1) {
    const pick = await vscode.window.showQuickPick(
      claudeTerms.map((term) => ({ label: term.name, t: term })),
      { title: t('Close which session?'), placeHolder: t('Pick the Claude session to close') }
    );
    if (!pick) return;
    pick.t.show();
    pick.t.sendText(slash);
    return;
  }
  void vscode.window.showInformationMessage(t('AIOS Glass: no live Claude session to close. Open or focus the session you want to close, then try again.'));
}

/** Quick-pick across all commands, then run the chosen one. */
export async function runRitualPicker(): Promise<void> {
  const cmds = discoverCommands();
  const pick = await pickWithAsk(
    cmds.map((c) => ({ label: `/aios:${c.name}`, description: c.cadence, detail: c.description, cmd: c })),
    { title: t('Run an AIOS command'), placeHolder: t('Pick a command — or type what you need'), matchOnDetail: true }
  );
  if (pick) await runRitual(pick.cmd);
}

// ── Always-new actions ────────────────────────────────────────────────────

/** Spawn a named worker via the spawn wrapper (always a fresh terminal). */
export async function launchSpawn(name: string, task?: string, opts?: { model?: string; launcherDefault?: boolean; bus?: boolean; effort?: string }): Promise<boolean> {
  if (!WORKER_NAME.test(name)) {
    log(`spawn: REFUSED, '${name.replace(/[^\x20-\x7e]/g, '?')}' is not a worker name (letters, digits, _ -), which is all the spawn wrapper accepts`);
    void vscode.window.showErrorMessage(`AIOS Glass: “${name.replace(/[^\x20-\x7e]/g, '?')}” is not a worker name (letters, digits, _ -), so nothing was started.`);
    return false;
  }
  // Icon comes from the agent's own context (declared frontmatter `icon:`, else
  // inferred from its name/group/description) — so `lawyer` gets ⚖, `accountant`
  // a graph, etc. Builder keeps a distinct amber tab.
  const agent = discoverAgents().find((a) => a.name === name);
  const icon = iconForAgent(agent ?? { name });
  const color = name === 'aios-builder' ? 'terminal.ansiYellow' : 'terminal.ansiCyan';
  /* The worker's model, already decided by the caller (aios-app#230): an explicit `model`, what
     the framework's resolve-tier answered for the request's `tier`, or the wrapper's own default
     for the rung it pins (`launcherDefault`). There is no rung list here: a closed one lived on
     this line, went stale each time the ladder grew, and a rung it did not know started the
     worker on the default model in silence.
     NOTHING asked for (no model, no tier: every launch from Glass's own buttons, and a bus request
     that names neither) starts what the App starts in the same case, a session on the operator's
     SAVED model. The wrapper pins its own model unless told `--inherit-model`, so that flag is
     typed whenever the installed wrapper knows it (wrapperCaps reads the wrapper; an older one
     would take the flag as the worker's name). A value outside MODEL_SHAPE never reaches the
     command line: spawnModelFlag throws, and the bus handler turns that into a dead letter. */
  const readRc = (f: string) => { try { return fs.readFileSync(f, 'utf8'); } catch { return undefined; } };
  const asked = !!opts?.model || !!opts?.launcherDefault;
  const mf = spawnModelFlag({ model: opts?.model, launcherDefault: opts?.launcherDefault ? true : undefined },
    asked ? '' : inheritModelFlag(process.platform, os.homedir(), process.env, readRc, glassShell().shellPath), typedShell());
  let flag = mf.flag;
  if (mf.fellBack) log(`spawn '${name}': no model was asked for, and the spawn wrapper in your shell's startup file cannot start without one (it is not installed there, or it is older than that flag: run /aios:update, then open a new terminal); it starts on the wrapper's pinned model instead of your own default`);
  /* Contract 4 through the wrapper's own flag (canonical v0.8.9). Spelled by spawnOption: PowerShell's wrapper takes -Effort, and
     reads `--effort` as the worker's name, which refuses the whole line and starts nothing. */
  if (opts?.effort && /^(low|medium|high|xhigh|max)$/.test(opts.effort)) flag += `${spawnOption('effort', typedShell())} ${opts.effort} `;
  // Task transport hardening: launchSpawn TYPES the spawn command into a terminal
  // (runNew → sendText). A task with embedded newlines is typed as many Enter
  // presses, and a large body floods the integrated terminal — either can crash the
  // host (observed crashing Antigravity). So a multi-line or long task is handed off
  // via a temp file and the worker is told to read it (the shell wrapper does the
  // same indirection for its own long tasks); only short single-line tasks are
  // inlined into the typed command.
  const taskText = task?.trim() ?? '';
  let inlineTask = taskText;
  /* A control character (CR and LF among them) is never typed: see core/busPayload CONTROL_CHAR. */
  /* …and a word PowerShell would split on its way to a native program (core/spawnShell, aios-glass#62). */
  if (taskText && (hasControlChar(taskText) || taskText.length > 240 || splitsAsNativeArg(taskText, typedShell(), process.platform))) {
    try {
      /* A private run file (privateRun: ~/.aios/run, never the shared /tmp on Linux), so no other
         local user can plant the instructions a worker follows. A refusal lands in the catch below. */
      /* aios#231: the wrapper puts this line into ITS task file and grants only its own folder, so
         this folder is granted too, with the wrapper's own flag (canonical v0.8.13). An older
         wrapper takes an unknown flag as the worker's NAME, so wrapperCaps reads the installed
         wrapper and answers '' when it cannot take the flag: then the command is today's. */
      const taskFile = writeHandoffFile(`aios-spawn-task-${name}.md`, taskText);
      inlineTask = `Read ${taskFile} and follow the instructions inside.`;
      const grant = addDirFlag(path.dirname(taskFile), process.platform, os.homedir(), process.env, readRc, glassShell().shellPath);
      if (grant) flag += grant;
      else log(`spawn '${name}': the installed spawn wrapper takes no folder grant (canonical < v0.8.13); under blockReadsOutsideWorkingDirectories the worker cannot read ${taskFile}`);
    } catch (e) {
      /* This used to cut the task to 2000 chars and spawn anyway — a silent truncation that
         handed the worker a task ending mid-sentence and reported success. That is the exact
         shape of the incident this ticket exists for, sitting in the codebase as a "fallback".
         There is no safe way to shorten someone's instructions, so we refuse and say so. */
      void vscode.window.showErrorMessage(
        `AIOS Glass: could not write the task file for “${name}”, so the session was NOT started. ` +
        `Its task is ${byteLength(taskText)} bytes and delivering a shortened version could drop ` +
        `instructions silently.`,
      );
      log(`spawn '${name}': ABORTED — task file not written safely (${(e as Error).message}); truncating or inlining is not an option`);
      return false;
    }
  }
  // A bus spawn's first prompt is bus-typed — record exactly what the worker receives.
  if (opts?.bus && inlineTask) recordTyped(inlineTask, name, 'spawn');
  return runNew(`spawn ${flag}${shellQuote(name)}${inlineTask ? ` ${shellQuote(inlineTask)}` : ''}`, { name, icon, color }, name);   // name QUOTED: it can come from a daily-note link
}

/**
 * Dispatch a COMMAND-routed task (e.g. `/aios:ingest <url>`) in its OWN fresh
 * terminal+session — the command-shaped sibling of {@link launchSpawn}. Some
 * "Agents can handle" tasks route to a `/command` (ingests especially) rather
 * than a named `[[agent]]`; go-with-agents dispatches those here so they get the
 * same one-terminal-per-task treatment. Named (`--name`) from the task label when
 * it reduces to a clean token, so it shows in the Running list; the source `arg`
 * (a URL) is appended to the slash. Flag-with-value before the prompt is safe
 * (`--name` takes its value, the slash is the positional initial-prompt).
 */
export async function launchCommandInNewSession(command: string, arg?: string, label?: string): Promise<boolean> {
  const slash = `${command}${arg && arg.trim() ? ` ${arg.trim()}` : ''}`;
  const base = (label || command.replace(/^\/(?:aios:)?/, ''))
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const name = base && /^[a-z0-9]/.test(base) ? base.slice(0, 28).replace(/-+$/, '') : '';
  if (untypable(slash, 'the command')) return false;
  /* The argument can be any text of the note's line, so it takes runInSession's route (bus/launchCmd sessionLine): a text the
     shell would split, or one over 240 characters as in launchSpawn, goes by file and arrives whole. */
  let line: string;
  try { line = sessionLine(claudeBin(), name || undefined, slash, typedShell(), process.platform, writeHandoffFile, 240); }
  catch (e) {
    void vscode.window.showErrorMessage(`AIOS Glass: could not write the command to a private file, so nothing was started: ${(e as Error).message}`);
    log(`command: ABORTED — the command file was not written safely (${(e as Error).message}); typing it inline is not an option`);
    return false;
  }
  return runNew(line, { name: name || 'AIOS', icon: 'play', color: 'terminal.ansiCyan' }, name || undefined);
}

/**
 * Launch the primary session: if it's already running, focus it; otherwise run
 * the named primary wrapper in a fresh terminal to begin everything.
 */
export async function launchPrimary(name: string): Promise<void> {
  /* The name is typed as the whole command (the primary's wrapper), so it is checked, not quoted:
     in PowerShell a quoted word is a string, not a call. */
  if (!/^[A-Za-z0-9._-]+$/.test(name)) {
    log(`launchPrimary: REFUSED, '${name.replace(/[^\x20-\x7e]/g, '?')}' is not a session name (letters, digits, . _ -)`);
    void vscode.window.showErrorMessage(`AIOS Glass: the primary session's name in USER.md is not a plain name (letters, digits, . _ -), so it was not started.`);
    return;
  }
  const running = await listRunningAgents();
  const match = running.find((a) => a.name === name);
  if (match) {
    // Already running → REVEAL it (same as clicking its running-card row), don't relaunch.
    // Pass the pid so findAgentTerminal uses the robust process-ancestry match: the terminal's
    // DISPLAY name often differs from the session name, so the old name-only reveal silently
    // no-op'd — which read as "launch primary does nothing when it's already running".
    await revealAgentTerminal(name, match.pid);
    return;
  }
  runNew(name, { name, icon: 'aios-mark', color: 'terminal.ansiMagenta' }, name);
}

/** Resume a Claude conversation — always a new terminal with the session picker. */
/**
 * Resume a SPECIFIC session by id — the bus's `resume` verb.
 *
 * The sibling of {@link launchResume}: that one hands the operator Claude's own picker, which
 * needs a human in the chair. A bus request names the session it wants, so nothing may be picked
 * — the id goes straight on the command line and the terminal is named for the agent, exactly as
 * a spawn would be, so the resumed session reappears in the Running list under the name it
 * already answered to.
 *
 * NO `--name`, NO `--model`. A resume inherits both from the session it reopens; passing either
 * would re-name or re-pin the very identity the verb exists to preserve.
 */
export async function launchResumeSession(name: string, sessionId: string, prompt?: string, bus = false, extraArgs: string[] = [], from?: string): Promise<void> {
  const agent = discoverAgents().find((a) => a.name === name);
  const icon = iconForAgent(agent ?? { name });
  /* Same task-transport hardening as launchSpawn, for the same reason: this TYPES the command
     into a terminal, so a multi-line or long prompt becomes a burst of Enter presses that can
     crash the host. Long prompts go through a file; refusing beats silently shortening. */
  const text = prompt?.trim() ?? '';
  let inline = text;
  let taskFile: string | undefined;   // aios#231: its dir is granted with --add-dir, unless the shell reads it (via)
  let via: TaskTransport | undefined;
  /* A prompt that starts with `-` goes by file too, however short: inline it is claude's prompt argument,
     and claude parses an argument that starts with a dash as an option (`--permission-mode=…` would set
     that mode). The read-the-file line can never start with one. A spawn needs no such rule: the wrapper
     puts its own preamble first. */
  if (text && (hasControlChar(text) || text.length > 240 || text.startsWith('-') || splitsAsNativeArg(text, typedShell(), process.platform))) {   // core/busPayload CONTROL_CHAR and core/spawnShell, as for a spawn
    try {
      const f = writeHandoffFile(`aios-resume-task-${name}.md`, text);   // private run file (privateRun)
      taskFile = f;
      inline = `Read ${f} and follow the instructions inside.`;
    } catch (e) {
      log(`resume '${name}': ABORTED — prompt file not written safely (${(e as Error).message})`);
      void vscode.window.showErrorMessage(
        `AIOS Glass: could not write the prompt file for “${name}”, so the session was NOT resumed. ` +
        `Its prompt is ${byteLength(text)} bytes and delivering a shortened version could drop ` +
        `instructions silently.`,
      );
      log(`resume '${name}': ABORTED — prompt file unwritable and truncating is not an option`);
      return;
    }
    /* In a POSIX shell outside Windows the shell reads the file into the prompt, so the session is
       granted no folder and Claude Code has no folder-trust question to stop a background resume on
       (bus/launchCmd TaskTransport). What it receives first is then the prompt itself. */
    via = taskTransport(text, process.platform, typedShell());
    if (via === 'shell') inline = text;
  }
  /* QUOTED — the id is a filename read off disk and this string is typed into a live shell.
     core/resumeTarget already refuses an unsafe id; one guard is a policy, two is a boundary. */
  if (bus && inline) recordTyped(inline, name, 'resume', from);
  runNew(resumeCmd(claudeBin(), sessionId, extraArgs, inline, taskFile, typedShell(), via), { name, icon, color: 'terminal.ansiBlue' }, name);
  log(`resume '${name}' → session ${sessionId.slice(0, 8)}${inline ? ' with prompt' : ''}${taskFile ? (via === 'shell' ? ' (via file, read by the shell)' : ' (via file)') : ''}`);
}

/**
 * Which session does a name resume to? Through a persisted, incremental index of EVERY
 * transcript (agents/resumeIndex — byte-identical to the App's, pinned by hash in both repos),
 * never the 60 newest: a workforce night pushed named sessions out of that window and a resume
 * dead-lettered with "no transcript found" while 69 records carried the name. "Latest name wins"
 * is unchanged (core/resumeTarget). Both surfaces share ~/.aios/resume-index.json; saves are
 * tmp+rename, so concurrent writers can only lose a little incremental work, never corrupt it.
 */
const resumeIndex = new ResumeIndex(
  path.join(claudeConfigDir(), 'projects'),
  path.join(os.homedir(), '.aios', 'resume-index.json'),
);
export function resumeIdFor(name: string, excludeSessionId?: string): Promise<string | undefined> {
  return resumeIndex.lookup(name, excludeSessionId).catch(() => undefined);
}
/* App parity: the session's current name as its own transcript says it NOW (the last 2 MB hold the newest
   records), or '' when it matches `want` or cannot be read. A read failure never blocks a resume. */
export function currentNameIfStale(sessionId: string, want: string): string {
  const f = resumeIndex.fileOf(sessionId);
  if (!f) return '';
  try {
    const st = fs.statSync(f);
    const len = Math.min(st.size, 2 * 1024 * 1024);
    const fd = fs.openSync(f, 'r');
    try {
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, st.size - len);
      return staleResumeName(buf.toString('utf8'), want);
    } finally { fs.closeSync(fd); }
  } catch { return ''; }
}
/** Build the index in the background at activation, so the first resume does not pay for it. */
export function warmResumeIndex(): void { void resumeIndex.refresh().catch(() => undefined); }


/**
 * Resume picker. The operator picks the session INSIDE Claude's TUI, so Glass
 * can't name the terminal up front — but once picked, the session registers in
 * `~/.claude/sessions` with its real name and its pid descends from this
 * terminal's shell. Poll for that match and adopt the name as the terminal name
 * too. Best-effort vanity: renameWithArg only acts on the ACTIVE terminal, so we
 * rename the moment the match lands while the operator is still in it (retrying
 * while they are elsewhere); give up silently after 3 min or on terminal close.
 */
export async function launchResume(): Promise<void> {
  const t = newTerminal({ name: 'resume', icon: 'history', color: 'terminal.ansiBlue' });
  t.show();
  t.sendText(`${claudeBin()} --resume`);

  const shellPid = await t.processId;
  if (!shellPid) return;
  let closed = false;
  const sub = vscode.window.onDidCloseTerminal((x) => { if (x === t) { closed = true; sub.dispose(); } });
  const started = Date.now();

  const tick = async (): Promise<void> => {
    if (closed || Date.now() - started > 180000) { sub.dispose(); return; }
    try {
      const agents = await listRunningAgents();
      const ppidOf = await ppidTable(agents.map((a) => a.pid));
      for (const a of agents) {
        if (!a.name || a.name === '(unnamed)') continue;
        // Walk the session pid's ancestry — if it passes through our shell, it's
        // the session the operator just resumed in this terminal.
        let cur = a.pid;
        let ours = false;
        for (let i = 0; i < 64; i++) {
          if (cur === shellPid) { ours = true; break; }
          const pp = ppidOf.get(cur);
          if (pp === undefined || pp <= 1) break;
          cur = pp;
        }
        if (ours) {
          if (vscode.window.activeTerminal === t) {
            try { await vscode.commands.executeCommand('workbench.action.terminal.renameWithArg', { name: a.name }); afterOwnRename(t); } catch { /* best effort */ }
            sub.dispose();
            return;
          }
          break; // matched but terminal not active — retry next tick
        }
      }
    } catch { /* best effort */ }
    setTimeout(() => { void tick(); }, 2000);
  };
  setTimeout(() => { void tick(); }, 3000);
}

/** Kill a running spawned worker via spawn-kill. */
export async function launchKill(name: string): Promise<void> {
  runNew(`spawn-kill ${shellQuote(name)}`, { name: `kill ${name}`, icon: 'trash', color: 'terminal.ansiRed' });   // a session can rename itself to anything: quoted
}

/**
 * The integrated terminal in THIS window that holds a running session, or undefined.
 * Matches by PROCESS TREE (rename-proof): the terminal whose shell is an ancestor of the
 * session's claude PID. Never by name — a tab's name is not an identity (it can be renamed, and
 * whether `terminal.name` follows a rename depends on the editor), and a name that merely resembles the session's belongs to some other terminal (see
 * matchTerminal for the rule and its one exception). Undefined means "not in this window":
 * every caller already handles that, by saying so or by handing the request to a sibling.
 */
/**
 * `purpose`: 'act' (the default) when the caller types into the terminal or closes it, 'reveal' when
 * it only shows it. To act, the process table is read fresh and only the process tree decides: the
 * shared table is up to 15 s old on Windows, and a pid Windows reused since is still listed under its
 * old parent, so a cached read could bind a session to the operator's own shell. To reveal, the
 * cached table and, when no table can be read, an exact name are enough. 'locate' only asks whether
 * the terminal is in this window (the send loop's check, every pass): the cached table, which rescans
 * when the session's pid is missing from it, and never a name; the send itself then acts. A caller
 * acting on several sessions at once passes one fresh table read for all of them (`freshTable`).
 */
export async function findAgentTerminal(name: string, pid?: number, purpose: 'act' | 'locate' | 'reveal' = 'act', freshTable?: ReadonlyMap<number, number>): Promise<vscode.Terminal | undefined> {
  // When the caller didn't supply a pid, resolve it from the session registry
  // (~/.claude/sessions/<pid>.json — authoritative even for resumed / bare
  // `claude --resume` / externally-started sessions), so a terminal Glass didn't
  // create is still found by ancestry.
  if (!pid) {
    try { pid = (await listRunningAgents()).find((a) => a.name === name)?.pid; }
    catch { /* registry unreadable → no pid, so no ancestry match */ }
  }
  const ppidOf = purpose === 'act' ? (freshTable ?? await readPpidTable()) : await ppidTable(pid ? [pid] : []);
  const terminals = vscode.window.terminals;
  const refs: TerminalRef[] = await Promise.all(terminals.map(async (t) => ({ name: t.name, shellPid: await t.processId })));
  const i = matchTerminal(refs, name, pid, ppidOf, purpose === 'reveal');
  if (i === -1) return undefined;
  // Found by ancestry (a table and a pid): remember which session this terminal holds, so a
  // kill that arrives after the session ended still knows which tab it left.
  const sp = refs[i].shellPid;
  if (pid && ppidOf.size > 0 && sp) rememberTab(sp, { name, tabName: terminals[i].name });
  return terminals[i];
}

export async function revealAgentTerminal(name: string, pid?: number): Promise<void> {
  const term = await findAgentTerminal(name, pid, 'reveal');
  if (term) { term.show(false); return; }
  void vscode.window.showInformationMessage(`AIOS Glass: "${name}" ${t("isn't a terminal in this window — it may be running in another window.")}`);
}

/**
 * Run /aios:close-session in a specific running session's terminal — captures the
 * session (daily-note block / project report) BEFORE you kill it, so the work
 * isn't lost. Reveals + focuses the terminal (close-session is interactive — it
 * asks for a label etc.) and sends the command into its live Claude. Falls back to
 * a notice if it isn't an integrated terminal in this window.
 */
export async function closeSessionInTerminal(name: string, pid?: number): Promise<void> {
  const term = await findAgentTerminal(name, pid);
  if (term) { term.show(); term.sendText('/aios:close-session'); return; }
  void vscode.window.showInformationMessage(`AIOS Glass: "${name}" ${t("isn't a terminal in this window — open it there to run /aios:close-session.")}`);
}

/**
 * Send arbitrary text (a prompt, a slash command) INTO a named running session's
 * terminal — the "send" verb of the spawn-inbox command bus. Lets one session
 * message another (e.g. hand off a task, or nudge a stuck worker) through Glass,
 * which the human's IDE delivers natively — no synthetic keystrokes, no gate.
 * Reveals the target first (Claude reads submitted input), then sends + submits.
 * No-op-with-notice if the named session isn't a terminal in this window.
 */
/* Write an over-limit prompt to `~/.aios/bus-payloads/` and return the pointer to type.
   Not inside the spawn-inbox: that directory is watched for `*.json` requests and a stray file
   there is a request-shaped question nobody wants answered. Aged out on every write — these
   hold arbitrary prompt text. */
export function spillIfLong(name: string, text: string): { text: string; failed: boolean } {
  if (!needsPointer(text)) return { text, failed: false };
  try {
    const dir = path.join(os.homedir(), '.aios', 'bus-payloads');
    fs.mkdirSync(dir, { recursive: true });
    const now = Date.now();
    try {
      for (const f of fs.readdirSync(dir)) {
        const fp = path.join(dir, f);
        try { if (isStalePayload(fs.statSync(fp).mtimeMs, now)) fs.unlinkSync(fp); } catch { /* next */ }
      }
    } catch { /* no dir yet */ }
    const safe = String(name || 'session').replace(/[^a-z0-9-]/gi, '-').slice(0, 40);
    const file = path.join(dir, `${safe}-${now}.md`);
    fs.writeFileSync(file, text, { mode: 0o600 });   // arbitrary prompt text: owner-only
    log(`spawn-inbox: send → '${name}' ${hasControlChar(text) ? 'holds a control character, which is never typed' : `is ${byteLength(text)} bytes`}; delivering a pointer to ${file}`);
    return { text: pointerText(file), failed: false };
  } catch {
    return { text, failed: true };
  }
}

/** `lastLook` (a bus message, aios-app#433) is asked once the terminal is found, with nothing between its answer and the typing:
 *  `hold` types nothing, `enter` presses Enter on the message already in the box. */
export async function sendToSession(name: string, text: string, pid?: number, lastLook?: (term: vscode.Terminal) => Promise<'type' | 'enter' | 'hold'>): Promise<'typed' | 'held' | 'failed'> {
  const term = await findAgentTerminal(name, pid);
  /* NEVER hand a long prompt to sendText. A ~2.6KB bus send arrived cut at byte 2043
     with no error on any surface; the dropped tail carried a "do NOT push" instruction. That
     ceiling lives inside the VS Code extension host, is not measurable from the App side, and
     can move under an upgrade — so nothing here relies on knowing it. Above the one ceiling
     that WAS measured (1024, macOS MAX_CANON) the text goes to a file and only a pointer is
     typed. The gate sits inside sendToSession rather than at the bus so every caller is
     covered, not just the one that had the incident. */
  const payload = spillIfLong(name, text);
  if (payload.failed) {
    void vscode.window.showWarningMessage(
      `AIOS Glass: refusing to send ${byteLength(text)} bytes to “${name}” — the message exceeds the inline limit and its payload file could not be written. Nothing was delivered.`,
    );
    return 'failed';   // loud and undelivered beats silent and partial
  }
  if (term) {
    const say = lastLook ? await lastLook(term) : 'type';
    if (say === 'hold') return 'held';
    term.show();
    if (say === 'enter') { term.sendText('', true); return 'typed'; }
    /* TWO WRITES, not one — text first, Enter after a beat.
       Claude Code turns on BRACKETED PASTE. `sendText(x)` appends the newline and the terminal
       delivers the whole thing as ONE paste, and inside a paste a carriage return is literal:
       it lands as a newline in the composer instead of submitting. The message arrives and
       simply never goes. Observed live — a send appeared in the target's composer unsent, then
       only went when the retry arrived behind it.
       A person pastes and then presses Enter, after the paste has closed; so do we. The App
       fixed this in its own send path and the knowledge never crossed to Glass, which is the
       shared-module gap in miniature: a comment in one repo is not a fix in the other. */
    term.sendText(payload.text, false);              // the text, WITHOUT a newline
    setTimeout(() => { try { term.sendText('', true); } catch { /* terminal closed */ } }, 80);
    return 'typed';
  }
  void vscode.window.showInformationMessage(`AIOS Glass: "${name}" ${t("isn't a terminal in this window — can't deliver the message.")}`);
  return 'failed';
}

/**
 * Interrupt a running session — send Esc to its terminal, exactly like pressing
 * Escape, stopping Claude mid-task. Doesn't steal focus (the row's status dot
 * flips busy→idle on the next poll). No-op-with-notice if it's not in this window.
 */
export async function interruptSessionTerminal(name: string, pid?: number): Promise<void> {
  const term = await findAgentTerminal(name, pid);
  if (term) { term.sendText('\u001b', false); return; } // ESC, no newline
  void vscode.window.showInformationMessage(`AIOS Glass: "${name}" ${t("isn't a terminal in this window.")}`);
}

/**
 * Close a running session's terminal — like clicking the IDE terminal's trash.
 * Disposing the terminal SIGHUPs the shell + its children (claude + respawn
 * loop), so it stops cleanly. Falls back to `spawn-kill` only when the session
 * isn't an integrated terminal in this window (e.g. another window / machine).
 */
export async function disposeAgentTerminal(name: string, pid?: number): Promise<KillOutcome> {
  const t = await findAgentTerminal(name, pid);
  if (t) { t.dispose(); invalidatePpidTable(); return { did: 'disposed', closed: 1, busy: [] }; }
  const live = (await listRunningAgents()).some((a) => (pid ? a.pid === pid : a.name === name));
  // The session is gone from the registry: the terminal it ran in is still open at a shell
  // prompt. Close the one the ledger names (never one found by name), unless its shell is busy.
  const open = live ? [] : await openShellPids();
  const candidates = live ? [] : open.filter((o) => tabLedger[String(o.shellPid)]?.name === name);
  const startOf = new Map(await Promise.all(candidates.map(async (o) => [o.shellPid, await processStartMs(o.shellPid)] as [number, number | undefined])));
  const left = live ? [] : tabsLeftBy(tabLedger, name, candidates.map((o) => o.shellPid), startOf);
  // A fresh process-table read, taken now, just before closing: never a cached one, in which a
  // command started a moment ago would read as an idle shell.
  // Renamed: compared only for terminals created with a fixed name. An unnamed terminal's title is
  // its running process ("claude", then "zsh"), so a changed title there says nothing about the operator.
  const named = open.filter((o) => !!(o.term.creationOptions as { name?: string } | undefined)?.name);
  const renamed = renamedTabs(tabLedger, left, new Map(named.map((o) => [o.shellPid, o.term.name] as [number, string])));
  const [ppidOf, ttys] = left.length ? await Promise.all([readPpidTable(), readTtyTable()]) : [new Map<number, number>(), new Map<number, string>()];
  const plan = killPlan({ terminalHere: false, live, left, ppidOf, ttys, renamed });
  if (plan.do === 'spawn-kill') {
    runNew(`spawn-kill ${shellQuote(name)}`, { name: `kill ${name}`, icon: 'trash', color: 'terminal.ansiRed' });   // a session can rename itself to anything: quoted
    return { did: 'spawn-kill', closed: 0, busy: [] };
  }
  if (plan.do === 'close-left') {
    for (const sp of plan.close) open.find((o) => o.shellPid === sp)?.term.dispose();
    invalidatePpidTable();
    return { did: 'closed-left', closed: plan.close.length, busy: plan.busy, renamed: plan.renamed };
  }
  return { did: 'nothing', closed: 0, busy: [] };
}

/**
 * Kill-guard (the shared sentinel; every kill surface calls this one
 * primitive). Kill is destructive and irreversible (it SIGHUPs Claude + its
 * children), so an explicit close ALWAYS shows the 3-option QuickPick — capture
 * the work first, kill now (harvesting any post-its so they aren't lost), or
 * cancel. Predictability over cleverness: the earlier fast-path (idle + no notes
 * → straight kill) made the affordance unpredictable — whether the sentinel
 * appeared hinged on the registry's `status` string, which is noisy (a working
 * session can read idle between polls, and vice-versa), so the SAME click behaved
 * differently run to run. Now the confirm is unconditional; busy state + note
 * count are still surfaced in the prompt, they just no longer GATE it. Post-its
 * die at kill either way (harvested first, never dropped).
 */
export async function killGuardedDispose(name: string, pid?: number): Promise<void> {
  const running = await listRunningAgents();
  const me = running.find((a) => (pid && a.pid === pid) || a.name === name);
  const busy = /busy|working|running/i.test(me?.status || '');
  const noteCount = getSessionNotes(name).length;

  const notesTag = noteCount ? ` · ${noteCount} ${noteCount > 1 ? t('notes') : t('note')}` : '';

  // aiosGlass.killBehavior lets the operator skip the prompt: 'ask' (default) shows the
  // 3-option QuickPick; 'kill' always kills now; 'capture' always runs /close-session first.
  // The confirm stays UNCONDITIONAL in 'ask' mode (predictable — see the doc-comment above);
  // this setting is the operator's explicit opt-out, not a heuristic fast-path.
  const behavior = vscode.workspace.getConfiguration('aiosGlass').get<string>('killBehavior', 'ask');
  let choice: 'capture' | 'kill';
  if (behavior === 'kill') {
    choice = 'kill';
  } else if (behavior === 'capture') {
    choice = 'capture';
  } else {
    const pick = await vscode.window.showQuickPick(
      [
        { label: '$(book) ' + t('Capture & close'), description: t('run /close-session first — keep the work'), id: 'capture' },
        { label: '$(trash) ' + t('Kill now'), description: noteCount ? t('harvest the notes, then kill') : t('close the terminal — stops Claude'), id: 'kill' },
        { label: '$(close) ' + t('Cancel'), description: t('leave it running'), id: 'cancel' },
      ],
      {
        title: `${t('Close')} “${name}”?${busy ? ' · ' + t('busy') : ''}${notesTag}`,
        placeHolder: t('Tip: set “Kill Behavior” in settings to skip this prompt'),
      }
    );
    if (!pick || pick.id === 'cancel') return;
    choice = pick.id as 'capture' | 'kill';
  }

  if (noteCount) await harvestSessionNotes(name); // harvest before either close path — never drop a reminder
  if (choice === 'capture') { await closeSessionInTerminal(name, pid); return; }
  const outcome = await disposeAgentTerminal(name, pid);
  if (killLeftOpen(outcome)) void vscode.window.showWarningMessage(`AIOS Glass: "${name}" ${t('has ended; its terminal was left open (something may be running in it, or it was renamed). See the AIOS Glass log.')}`);
}

/** Launch native Claude with a natural-language prompt — fresh terminal. */
export async function launchPrompt(text: string): Promise<void> {
  runNew(`${claudeBin()} ${shellQuote(text)}`, { name: 'AIOS', icon: 'aios-mark' });
}

/**
 * "Ask AIOS" — route a natural-language intent to a FRESH session that finds and
 * runs the best-matching AIOS action (agent / command / skill / task). Claude is
 * the semantic engine; Glass just hands it the words. Terminal + session are
 * named from the intent (e.g. `ask-social-media`) so the Running list reads
 * what it's about.
 */
export async function askAios(intent: string): Promise<void> {
  const t = intent.trim();
  if (!t) return;
  /* app#66: a dated USER.md identity the intent names ("start atlas" → atlas-16-10-26), letters
     folded rather than dropped, and never the name of a session already running. */
  let identities: Set<string> = new Set();
  try { const root = frameworkRoot(); if (root) identities = identityNamesIn(fs.readFileSync(path.join(root, 'USER.md'), 'utf8')); } catch { /* no USER.md */ }
  const live = (await listRunningAgents().catch(() => [])).map((a) => a.name);
  const name = askSessionName(t, { identities, live });
  /* The intent sits in typographic quotes, never ASCII ones: Windows PowerShell 5.1 (and pwsh for a
     .cmd shim) hands a native program a word holding `"` split in pieces (aios-glass#62). */
  const prompt =
    `Find the right AIOS action for this intent and run it: \u201c${t}\u201d. ` +
    `Search my agents, /aios: commands, skills, and frequent tasks; pick the best match, ` +
    `tell me in one line which you chose and why, then execute it. If nothing fits, say so and suggest the 2-3 closest options.`;
  /* An intent that would still not arrive as written (its own `"`, a control character) goes by file,
     the way a spawn's task does, and the line points at it. */
  const shell = typedShell();
  let inline = prompt;
  let taskFile: string | undefined;
  if (hasControlChar(prompt) || splitsAsNativeArg(prompt, shell, process.platform)) {
    try { taskFile = writeHandoffFile(`aios-ask-task-${name}.md`, prompt); inline = `Read ${taskFile} and follow the instructions inside.`; }
    catch (e) {
      void vscode.window.showErrorMessage(`AIOS Glass: could not write the Ask AIOS prompt safely, so nothing was started: ${(e as Error).message}`);
      return;
    }
  }
  /* Async now (it reads the registry), so a throw would surface as an unhandled rejection in callers
     that used to catch it synchronously — contain it here instead. */
  try { runNew(askCmd(claudeBin(), name, inline, taskFile, shell), { name, icon: 'sparkle', color: 'terminal.ansiYellow' }, name); }
  catch (e) { swallow('askAios → runNew', e); }
}

/**
 * "Let Claude help" on the Health card (App parity, 0.12.0): a health-help session briefed with
 * what is not green, in `default` permission mode so it asks before every command. The brief is a
 * private run file (privateRun), never typed. Refuses, and says why, if that file cannot be written.
 */
export function launchHealthHelp(brief: string): void {
  let file: string;
  try { file = writeHandoffFile('aios-task-health-help.md', brief); }
  catch (e) {
    void vscode.window.showErrorMessage(`AIOS Glass: could not write the help brief safely, so nothing was started: ${(e as Error).message}`);
    return;
  }
  const prompt = `Read ${file} and follow the instructions inside.`;
  try { runNew(healthHelpCmd(claudeBin(), file, prompt, typedShell()), { name: 'health-help', icon: 'heart', color: 'terminal.ansiGreen' }); }
  catch (e) { swallow('launchHealthHelp → runNew', e); }
}

/**
 * QuickPick wrapper with the "Ask AIOS" fallback: whatever's typed becomes an
 * alwaysShow ask-item, so a search that matches nothing still resolves — Claude
 * picks the action by MEANING instead of the picker's lexical fuzzy match.
 * Resolves the chosen item, or undefined (cancelled / routed to Ask AIOS).
 */
export function pickWithAsk<T extends vscode.QuickPickItem>(
  items: T[],
  opts: { title?: string; placeHolder?: string; matchOnDescription?: boolean; matchOnDetail?: boolean }
): Promise<T | undefined> {
  type AskItem = vscode.QuickPickItem & { __ask?: boolean };
  return new Promise((resolve) => {
    const qp = vscode.window.createQuickPick<T | AskItem>();
    qp.title = opts.title;
    qp.placeholder = opts.placeHolder;
    qp.matchOnDescription = !!opts.matchOnDescription;
    qp.matchOnDetail = !!opts.matchOnDetail;
    // ONE stable Ask item (no echoed value — the input box already shows what you
    // typed). Appended only while there's a query, and ONLY when that query toggles
    // empty↔typed — never per keystroke. (Reassigning qp.items on each character
    // resets the highlighted row and makes native filtering flicker.)
    const askItem: AskItem = { label: '$(sparkle) ' + t('Ask AIOS with what you typed'), description: t('no exact match? — Claude matches your ask to the right context & tools and runs it'), alwaysShow: true, __ask: true };
    qp.items = items;
    let hasQuery = false;
    qp.onDidChangeValue((v) => {
      const now = v.trim().length > 0;
      if (now === hasQuery) return;
      hasQuery = now;
      qp.items = now ? [...items, askItem] : items;
    });
    // CAPTURE on accept, DISPATCH from onDidHide. Resolving (or opening any
    // follow-up QuickPick/InputBox) from inside onDidAccept races the picker's own
    // async hide/dispose — the dying picker's focus churn instantly dismisses the
    // next UI (e.g. the "Run in…" terminal picker), so clicks silently did nothing.
    let accepted: T | undefined;
    let askValue = '';
    qp.onDidAccept(() => {
      const s = qp.selectedItems[0] as (T & AskItem) | undefined;
      if (s && s.__ask) askValue = qp.value.trim();
      else accepted = s as T | undefined;
      qp.hide();
    });
    qp.onDidHide(() => {
      qp.dispose();
      if (askValue) { try { askAios(askValue); } catch (e) { swallow('pickWithAsk → askAios', e); } resolve(undefined); return; }
      resolve(accepted); // undefined on Esc — same contract as before
    });
    qp.show();
  });
}

/** Run a bare claude subcommand (e.g. `auth login`) in a fresh, named terminal. */
export async function launchClaude(subcommand: string): Promise<void> {
  const tag = subcommand.split(/\s+/)[0] || 'claude'; // e.g. "auth"
  runNew(`${claudeBin()} ${subcommand}`, { name: tag, icon: 'account', color: 'terminal.ansiWhite' });
}

/**
 * Silent account swap — runs `claude-identity.sh switch <email>` HEADLESSLY (no
 * terminal): it swaps the Keychain creds + ~/.claude.json oauthAccount in place,
 * logs to ~/.claude/swap-log.jsonl, and the statusline (context-monitor.py)
 * shows the swap banner for its TTL. Nothing restarts; in-session work continues.
 */
export async function launchAccountSwap(email: string): Promise<void> {
  const r = await swapAccount(email, 'manual (AIOS Glass)');
  if (r.ok) { vscode.window.setStatusBarMessage(`$(arrow-swap) Swapped to ${email}`, 5000); return; }
  void vscode.window.showWarningMessage(r.missing === 'framework' ? t('AIOS Glass: framework path not found — cannot swap account.')
    : r.missing === 'bash' ? t('AIOS Glass: Git Bash not found — install Git for Windows to switch accounts.')
    : `${t('AIOS Glass: account swap failed —')} ${(r.message ?? '').slice(0, 160)}`);
}

/** The framework's answer when another switch holds its lock: nothing was changed (claude-identity.sh SEAT_BUSY). */
const SEAT_BUSY = 75;

/** The switch itself, which tells the operator nothing: the caller does. `reason` goes into the statusline's banner marker. */
export async function swapAccount(email: string, reason: string): Promise<{ ok: boolean; busy?: boolean; missing?: 'framework' | 'bash'; message?: string }> {
  const root = frameworkRoot();
  if (!root) return { ok: false, missing: 'framework', message: 'framework path not found' };
  const script = path.join(root, 'hooks', 'claude-identity', 'claude-identity.sh');
  const claudeJson = claudeJsonPath();
  const readAccount = (): string => {
    try { return JSON.parse(fs.readFileSync(claudeJson, 'utf8'))?.oauthAccount?.emailAddress || ''; } catch { return ''; }
  };
  const fromEmail = readAccount(); // outgoing account, for the statusline banner
  const bash = resolveBash();   // Git Bash on Windows, never WSL's launcher (review, 0.5.14)
  if (!bash) return { ok: false, missing: 'bash', message: 'Git Bash not found' };
  return new Promise((resolve) => {
    execFile(bash, [script, 'switch', email], { timeout: 20000, windowsHide: true }, (err, _out, stderr) => {
      if (err) return resolve({ ok: false, busy: (err as { code?: unknown }).code === SEAT_BUSY, message: stderr || err.message });
      // The manual `switch` only logs; write the swap-notification marker the
      // statusline (context-monitor.py) reads, so the swap banner shows for its
      // TTL — exactly what the autopilot (_watch.py) does after its swaps.
      try {
        fs.writeFileSync(
          swapMarkerPath(),
          JSON.stringify({ from: fromEmail, to: readAccount() || email, ts: Math.floor(Date.now() / 1000), reason })
        );
      } catch { /* banner is best-effort */ }
      accountsChanged();   // the cached answer still names the old seat as active
      resolve({ ok: true });
    });
  });
}
