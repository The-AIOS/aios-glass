/**
 * What a `kill` does, and which terminal a session left behind — the decision half of
 * disposeAgentTerminal.
 *
 * A terminal outlives its session: after `/exit` the `spawn` wrapper returns to the shell
 * prompt and the tab stays open. Nothing in the terminal says which session ran there, and a
 * name is not an identity (see terminalMatch), so Glass keeps a ledger: shell pid → the last
 * session seen running in that terminal. A kill for a session that already ended closes the
 * terminal the ledger names, never one that merely looks like it.
 *
 * Pure and vscode-free so it can be tested without an editor host.
 */
import { sameProcessStart } from '@the-aios/surface-core/procStart';

/** The last session seen in a terminal, and when that terminal's shell started (epoch ms), so a
 *  shell pid reused by a later process is not taken for the same terminal. */
export interface TabNote { name: string; sessionId?: string; shellStart?: number;
  /** The tab's title when the session was first seen in it: a different title at kill time means
   *  the operator renamed the tab, and a renamed tab is theirs, not the session's. */
  tabName?: string; }

/** Shell pid (as a string key) → the last session seen in that terminal. */
export type TabLedger = Record<string, TabNote>;

/**
 * The ledger with `shellPid` noted as holding `note`. A newer session in the same terminal
 * replaces the older one, and a name lives in one terminal only: a live session's name is
 * unique, so when it is seen in a terminal, any other terminal noted under that name ran an
 * earlier session of it and is forgotten (a kill must not close that one too).
 */
export function noteTab(ledger: TabLedger, shellPid: number, note: TabNote): TabLedger {
  const key = String(shellPid);
  const cur = ledger[key];
  const elsewhere = Object.keys(ledger).filter((k) => k !== key && ledger[k].name === note.name);
  const shellStart = note.shellStart ?? cur?.shellStart;
  // The first title seen for this session in this terminal is the one kept; later notes do not move it.
  const sameSession = !!cur && cur.name === note.name;
  const tabName = sameSession ? (cur.tabName ?? note.tabName) : note.tabName;
  if (!elsewhere.length && cur && cur.name === note.name && (cur.sessionId ?? '') === (note.sessionId ?? cur.sessionId ?? '') && cur.shellStart === shellStart && cur.tabName === tabName) return ledger;
  const out: TabLedger = {};
  for (const k of Object.keys(ledger)) if (!elsewhere.includes(k)) out[k] = ledger[k];
  const sessionId = note.sessionId ?? (cur && cur.name === note.name ? cur.sessionId : undefined);
  out[key] = { name: note.name, ...(sessionId ? { sessionId } : {}), ...(shellStart !== undefined ? { shellStart } : {}), ...(tabName !== undefined ? { tabName } : {}) };
  return out;
}

/** The ledger with the noted title of `shellPid` set to `title`: Glass renamed that tab itself. */
export function retitleTab(ledger: TabLedger, shellPid: number, title: string): TabLedger {
  const cur = ledger[String(shellPid)];
  if (!cur || cur.tabName === title) return ledger;
  return { ...ledger, [String(shellPid)]: { ...cur, tabName: title } };
}

/** The ledger without the terminals that are no longer open. */
export function pruneLedger(ledger: TabLedger, openShellPids: readonly number[]): TabLedger {
  const open = new Set(openShellPids.map(String));
  const keys = Object.keys(ledger);
  if (keys.every((k) => open.has(k))) return ledger;
  const out: TabLedger = {};
  for (const k of keys) if (open.has(k)) out[k] = ledger[k];
  return out;
}

/**
 * Shell pids of the open terminals whose last session was `name`. `startOf` gives when the process
 * now holding each pid started: a terminal whose shell started at another time is a new terminal
 * that got a recycled pid (after a window reload, say), never the one the session left.
 */
export function tabsLeftBy(ledger: TabLedger, name: string, openShellPids: readonly number[],
  startOf: ReadonlyMap<number, number | undefined> = new Map()): number[] {
  return openShellPids.filter((p) => {
    const note = ledger[String(p)];
    return note?.name === name && sameProcessStart(note.shellStart, startOf.get(p));
  });
}

/** Direct children of `pid` in a pid → ppid map. */
export function childrenOf(pid: number, ppidOf: ReadonlyMap<number, number>): number[] {
  const out: number[] = [];
  for (const [child, parent] of ppidOf) if (parent === pid) out.push(child);
  return out;
}

/** A terminal that is not closed because something is running in its shell. */
export interface BusyTab { shellPid: number; running: number[]; }

export interface KillFacts {
  /** The session's terminal was found in this window (by process ancestry). */
  terminalHere: boolean;
  /** The session is in the registry (a process to kill exists somewhere). */
  live: boolean;
  /** Open terminals the ledger says this session left (tabsLeftBy). */
  left: readonly number[];
  /** pid → ppid, read fresh for this kill; empty when the process table could not be read. */
  ppidOf: ReadonlyMap<number, number>;
  /** Of `left`, the terminals whose title is no longer the one noted (renamedTabs). */
  renamed?: readonly number[];
  /** POSIX only: pid → its controlling terminal (readTtyTable). Empty on Windows, or when it could not
   *  be read: then any child of the shell counts as running. */
  ttys?: ReadonlyMap<number, string>;
}

/**
 * What is running in a terminal's shell: [] when it is idle at its prompt. A command is a direct child
 * of the shell, and on POSIX it must also be on the shell's own terminal: zsh-async prompts (Pure,
 * anything built on zpty) keep a worker under an idle shell on a pty of its own, which "has a child"
 * read as busy. Everything the operator runs stays on the shell's terminal and keeps counting: a
 * foreground command, a command substitution, a job stopped with Ctrl-Z, a job sent to the background
 * with &. Same rule as the AIOS App's busy check. Without a terminal for the shell (Windows, or `?`),
 * any direct child is running.
 */
export function runningIn(shellPid: number, ppidOf: ReadonlyMap<number, number>, ttys: ReadonlyMap<number, string> = new Map()): number[] {
  const own = ttys.get(shellPid);
  const kids = childrenOf(shellPid, ppidOf);
  if (!own || /^\?+$/.test(own)) return kids;
  /* The two tables are separate reads: a child forked between them has no terminal here yet, and
     counts as running (a doubt never closes a terminal). */
  return kids.filter((c) => { const t = ttys.get(c); return t === undefined || t === own; });
}

/** Of `left`, the terminals whose current title differs from the title noted for the session. */
export function renamedTabs(ledger: TabLedger, left: readonly number[], titleOf: ReadonlyMap<number, string>): number[] {
  return left.filter((p) => {
    const noted = ledger[String(p)]?.tabName;
    const now = titleOf.get(p);
    return noted !== undefined && now !== undefined && noted !== now;
  });
}

export type KillPlan =
  | { do: 'dispose' }
  | { do: 'spawn-kill' }
  | { do: 'close-left'; close: number[]; busy: BusyTab[]; renamed: number[] }
  | { do: 'nothing' };

/**
 * - Its terminal is here: dispose it (closing the tab stops the shell, claude and the wrapper).
 * - Live, but not in a terminal of this window: `spawn-kill`, which finds the process by name.
 * - Not live: close the terminals it left, except any whose shell has something running, which
 *   is reported and left alone, and any the operator renamed. With no process table an idle shell
 *   cannot be told from a busy one, so nothing is closed. A session that left no terminal has nothing to close: no
 *   `spawn-kill` terminal is opened for it, there being no process to kill.
 */
export function killPlan(f: KillFacts): KillPlan {
  if (f.terminalHere) return { do: 'dispose' };
  if (f.live) return { do: 'spawn-kill' };
  if (f.left.length === 0) return { do: 'nothing' };
  const close: number[] = [];
  const busy: BusyTab[] = [];
  const renamed = new Set(f.renamed ?? []);
  for (const shellPid of f.left) {
    if (renamed.has(shellPid)) continue;
    const running = runningIn(shellPid, f.ppidOf, f.ttys);
    if (f.ppidOf.size > 0 && running.length === 0) close.push(shellPid); else busy.push({ shellPid, running });
  }
  return { do: 'close-left', close, busy, renamed: f.left.filter((p) => renamed.has(p)) };
}

/** What a kill did, for the caller to report truthfully. */
export interface KillOutcome {
  did: 'disposed' | 'spawn-kill' | 'closed-left' | 'nothing';
  /** Terminals closed. */
  closed: number;
  /** Terminals the session left that were NOT closed because their shell is busy, or because what
   *  runs in it could not be read (running: []). */
  busy: BusyTab[];
  /** Terminals the session left that were NOT closed because the operator renamed them. */
  renamed?: number[];
}

/** True when the kill left open a terminal it was meant to close: the request is not done. */
export function killLeftOpen(o: KillOutcome): boolean {
  return o.busy.length > 0 || (o.renamed?.length ?? 0) > 0;
}

/** The log line for a kill, one wording for every outcome. It never says "closed" when nothing closed. */
export function killReport(name: string, o: KillOutcome): string {
  if (o.did === 'disposed') return `kill '${name}': closed its terminal`;
  if (o.did === 'spawn-kill') return `kill '${name}': live, but not in a terminal of this window: ran spawn-kill`;
  if (o.did === 'nothing') return `kill '${name}': no live session and no terminal left by one: nothing to close`;
  if (!killLeftOpen(o)) return `kill '${name}': no live session; closed the terminal it left`;
  const running = o.busy.filter((b) => b.running.length);
  const unread = o.busy.filter((b) => !b.running.length);
  const why: string[] = [];
  if (running.length) why.push(`left ${running.length} open because something is running in it (${running.map((b) => `shell ${b.shellPid} is running pid ${b.running.join(', ')}`).join('; ')})`);
  if (unread.length) why.push(`left ${unread.length} open because what is running in it could not be read`);
  if (o.renamed?.length) why.push(`left ${o.renamed.length} open because it was renamed`);
  return `kill '${name}': no live session; ${o.closed ? `closed ${o.closed} terminal it left, and ` : ''}${why.join('; ')}`;
}

/** A binding the ledger feed found: the session `pid` named `name` runs under the terminal whose shell is `shellPid`. */
export interface Candidate { pid: number; name: string; sessionId?: string; shellPid: number; tabName?: string }

/**
 * Which of the feed's bindings may be recorded (#63). The feed reads a process table that can be up to
 * 15 s old on Windows, and a pid Windows reused since is still listed under its old parent: an idle
 * operator terminal could be recorded as an ended session's tab, which a later kill then closes. So a
 * binding the ledger already holds for that session is refreshed from the cached table (it was proven
 * when first recorded), and a NEW or changed one is recorded only when a fresh table confirms it:
 * the session's pid runs under that shell now. `fresh` is that table, read once for all new ones; empty
 * (unreadable) confirms nothing. A new binding is rare (once per session start), so the fresh read is
 * too; the steady three-second feed stays on the cache.
 */
export function bindingsToRecord(cands: readonly Candidate[], ledger: TabLedger, fresh: ReadonlyMap<number, number>,
  ancestors: (pid: number, ppidOf: ReadonlyMap<number, number>) => Set<number>): Candidate[] {
  return cands.filter((c) => {
    const n = ledger[String(c.shellPid)];
    const held = !!n && n.name === c.name && (c.sessionId === undefined || n.sessionId === c.sessionId);
    if (held) return true;
    return fresh.size > 0 && ancestors(c.pid, fresh).has(c.shellPid);
  });
}

/** True when at least one candidate is not already held by the ledger, so a fresh table is worth reading. */
export function needsFreshRead(cands: readonly Candidate[], ledger: TabLedger): boolean {
  return cands.some((c) => { const n = ledger[String(c.shellPid)]; return !n || n.name !== c.name || (c.sessionId !== undefined && n.sessionId !== c.sessionId); });
}
