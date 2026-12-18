import * as fs from 'fs';
import * as path from 'path';
import { recordedStart, sameProcessStart, processStartMs } from './procStart';
import { inScope, type SessionScope } from './sessionScope';
import { claudeConfigDir } from './claudeDir';

export interface RunningAgent {
  pid: number;
  name: string;
  /** Claude's session status — e.g. 'busy' | 'idle' (empty if unknown). */
  status: string;
  /** The resumable Claude session id (uuid). */
  sessionId: string;
  /** Working directory the session runs in. */
  cwd: string;
  /** true when this looks like a spawn-managed/named session (spawn-kill applies). */
  spawned: boolean;
  /** Session start (epoch ms; 0 if the registry didn't record it). */
  startedAt: number;
  /** Last status change / activity (epoch ms; 0 if unknown). */
  updatedAt: number;
  /** Claude Code version running the session (may be empty). */
  version: string;
  /** What the session is blocked ON — present only while `status` is 'waiting', absent
   *  otherwise, because Claude Code's writer returns `{status:'waiting', waitingFor:<what>}`
   *  or `{status:'busy'|'idle', waitingFor:undefined}`. Its absence on an idle machine is the
   *  field working, not the field missing. */
  waitingFor?: string;
  /** When the CURRENT status was entered — i.e. how long it has been blocked, without us
   *  having to remember anything, so it survives a restart of the IDE. */
  statusUpdatedAt?: number;
  /** Claude Code's own session kind: 'interactive' for a terminal session, 'bg' for a background
   *  session (including the daemon's pre-started spares). Missing on older CLIs → 'interactive'. */
  kind: string;
  /** CLAUDE_CODE_ENTRYPOINT: 'cli' | 'claude-desktop' | 'claude-vscode' | 'remote' for a person;
   *  'sdk-cli' (`claude -p`) | 'sdk-py' | 'sdk-ts' for a program. */
  entrypoint: string;
  /** Names the session had before it was renamed (the registry's `formerNames`), newest last. */
  formerNames?: string[];
  /** #288: Remote Control is attached (the entry holds a `bridgeSessionId`). Only that it is there is kept, never the id. */
  remoteControl?: true;
}

/**
 * Detect live Claude sessions from Claude Code's OWN per-process registry at
 * `~/.claude/sessions/<pid>.json`. Each file carries the session's `name`,
 * `status` (busy/idle), `sessionId`, and `cwd` — authoritative regardless of
 * how the session launched (named wrapper, bare `claude --resume`, or spawn),
 * so even a resumed session shows its real name. We keep only PIDs still alive.
 *
 * This replaces the old `ps -E` env scan: the registry is cleaner, gives live
 * status for free, and avoids reading the process environment (which carries
 * the operator's secrets). Best-effort; resolves [] on any failure.
 *
 * #78: a live pid is not enough — a stale entry whose pid the OS handed to another process looked
 * live. An entry that records `procStart` counts only if the process holding the pid started then
 * (see procStart.ts); without it, or when the start time cannot be read, signal 0 decides as before.
 */
export async function listRunningAgents(): Promise<RunningAgent[]> {
  const candidates = await listRegistryEntries();
  const keep = await Promise.all(candidates.map(async ({ agent, recorded }) =>
    recorded === undefined || sameProcessStart(recorded, await processStartMs(agent.pid))));
  return candidates.filter((_, i) => keep[i]).map((c) => c.agent);
}

/** app#65: `formerNames` as the registry writes it — strings, or `{ name }` objects; anything else ignored.
 *  The AIOS App's reader, unchanged. */
export function formerNamesOf(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => (typeof x === 'string' ? x : x && typeof x === 'object' && typeof (x as { name?: unknown }).name === 'string' ? (x as { name: string }).name : ''))
    .map((s) => s.trim()).filter(Boolean);
}

function listRegistryEntries(): Promise<{ agent: RunningAgent; recorded: number | undefined }[]> {
  return new Promise((resolve) => {
    try {
      const dir = path.join(claudeConfigDir(), 'sessions');
      let files: string[];
      try {
        files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
      } catch {
        return resolve([]); // no registry dir → nothing to report
      }

      const out: { agent: RunningAgent; recorded: number | undefined }[] = [];
      for (const f of files) {
        let d: any;
        try {
          d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        } catch {
          continue; // skip unreadable / partially-written files
        }
        const pid = Number(d?.pid ?? path.basename(f, '.json'));
        if (!Number.isInteger(pid) || pid <= 0) continue;
        if (!isAlive(pid)) continue; // stale registry entry for a dead process

        const name = String(d?.name ?? '').trim() || '(unnamed)';
        out.push({ recorded: recordedStart(d ?? {}), agent: {
          pid,
          name,
          status: String(d?.status ?? '').trim(),
          sessionId: String(d?.sessionId ?? ''),
          cwd: String(d?.cwd ?? ''),
          // The registry doesn't record the launch wrapper, so this is a
          // heuristic: a named session is treated as spawn-managed (kill by
          // name via spawn-kill). Plain unnamed sessions aren't.
          spawned: name !== '(unnamed)',
          startedAt: Number(d?.startedAt) || 0,
          updatedAt: Number(d?.updatedAt) || 0,
          version: String(d?.version ?? '').trim(),
          ...(typeof d?.waitingFor === 'string' && d.waitingFor.trim() ? { waitingFor: d.waitingFor.trim() } : {}),
          ...(Number(d?.statusUpdatedAt) > 0 ? { statusUpdatedAt: Number(d.statusUpdatedAt) } : {}),
          kind: String(d?.kind ?? '').trim() || 'interactive',
          entrypoint: String(d?.entrypoint ?? '').trim(),
          ...(formerNamesOf(d?.formerNames).length ? { formerNames: formerNamesOf(d?.formerNames) } : {}),
          ...(typeof d?.bridgeSessionId === 'string' && d.bridgeSessionId.trim() ? { remoteControl: true as const } : {}),
        } });
      }

      // dedupe by pid (one file per pid, but be defensive)
      const seen = new Set<number>();
      resolve(out.filter(({ agent: a }) => (seen.has(a.pid) ? false : (seen.add(a.pid), true))));
    } catch {
      resolve([]);
    }
  });
}

/**
 * The sessions the OPERATOR is running, for everything that shows, alerts or broadcasts.
 *
 * Claude Code's background daemon keeps pre-started spare sessions so a background agent opens
 * instantly. They register like any other session but with no name, so they appeared under their
 * ids, and closing one made the daemon start a replacement (operator-reported 2026-09-24). The
 * registry says which is which: spares are `kind: "bg"`, terminal sessions `kind: "interactive"`
 * (measured in the 2.1.282 binary; Claude Code's own FleetView filters the same way). Same rule as
 * the App (`listOperatorSessions` in aios-app).
 *
 * listRunningAgents() keeps returning everything: name lookups for the spawn-inbox (send/kill)
 * must still reach a named background agent.
 */
/** `kind` marks only the daemon's sessions, so a headless SDK run (a plugin's review, `claude -p`)
 *  registers as `interactive` too; its `entrypoint` (`sdk-*`) is what gives it away. Same rule as
 *  aios-app's isOperatorSession (operator-found 2026-09-25). */
export function isOperatorSession(a: { kind: string; entrypoint: string }): boolean {
  return a.kind === 'interactive' && !/^sdk-/i.test(a.entrypoint);
}

/**
 * The operator's sessions out of everything registered, as the App decides it: not headless or
 * background (isOperatorSession) AND in scope (agents/sessionScope — the App's core/sessionScope,
 * copied unchanged): in a tab of this window, a primary of USER.md, messaged by the bus, or running
 * under the framework, an App workspace folder or a folder open in this window. Without a scope
 * (tests, or before activation) only the first half applies. Pure.
 */
export function operatorSessions(all: readonly RunningAgent[], scope?: SessionScope): RunningAgent[] {
  const mine = all.filter(isOperatorSession);
  if (!scope) return mine;
  return mine.filter((a) => inScope({ ...a, cwd: realOr(a.cwd || '') }, scope));
}
const realOr = (p: string): string => { try { return fs.realpathSync(p); } catch { return p; } };

/** The `aiosGlass.sessionScope` setting: 'all' (every session, as Glass always listed them: the
 *  default) or 'app' (the App's scope, per window). Anything else reads as 'all', so a mistyped value
 *  never hides a session. Pure. */
export type SessionScopeChoice = 'all' | 'app';
export function sessionScopeChoice(raw: unknown): SessionScopeChoice { return raw === 'app' ? 'app' : 'all'; }

/* The scope is built where the editor is (agents/operatorScope registers it at activation); this
   module stays vscode-free. A source answers `undefined` when no scope applies (the setting is 'all'). */
let scopeSource: ((all: readonly RunningAgent[]) => Promise<SessionScope | undefined>) | undefined;
export function setScopeSource(fn: (all: readonly RunningAgent[]) => Promise<SessionScope | undefined>): void { scopeSource = fn; }

export async function listOperatorSessions(): Promise<RunningAgent[]> {
  const all = await listRunningAgents();
  let scope: SessionScope | undefined;
  // A scope that cannot be built lists everything, as before: never hide a session that may need the operator.
  // (the source logs its own failure; this module stays vscode-free)
  try { scope = scopeSource ? await scopeSource(all) : undefined; } catch { scope = undefined; }
  return operatorSessions(all, scope);
}

/** True if the process is still running (ESRCH = dead; EPERM = alive, not ours). */
function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e: any) {
    return !!e && e.code === 'EPERM';
  }
}
