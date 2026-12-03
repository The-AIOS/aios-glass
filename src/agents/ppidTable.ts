import { execFile } from 'child_process';
import { parsePpidTable, parseWinPpidTable, WIN_PPID_COMMAND } from '../rituals/terminalMatch';

/**
 * The process table as pid → ppid, for walking the process tree: one reader for everything that
 * walks it (the terminal lookup, the tab ledger's 3-second feed, "Close sessions", a resume, a kill).
 *
 * On Windows a CIM scan (Get-CimInstance Win32_Process) costs about a second of CPU, and the AIOS
 * App froze on exactly this when it ran one per poll (its issue #131). So there a table is reused
 * for up to 15 s, never overlapped, and rescanned sooner (at most every 2 s) only when a pid the
 * caller lists is missing from it, so a session started in an existing terminal is found within a
 * couple of seconds. A failed scan is retried after 2 s, then 4, 8, up to 15 s while it keeps
 * failing. A kill or a terminal close invalidates it, so what Glass just changed is never read back
 * stale. Same rule, names and numbers as the operator-scope cache of the sessions-scope change
 * (agents/operatorScope), so the two can share this module.
 *
 * `ps` on macOS and Linux is cheap and is read fresh every time, as before.
 * EMPTY means the table could not be read: matchTerminal treats that, and only that, as "ancestry unknown".
 */
export const WIN_TABLE_MS = 15_000;
export const WIN_RESCAN_MS = 2_000;

type Table = Map<number, number>;
type Entry = { at: number; p: Promise<Table>; map?: Table };
let winTable: Entry | undefined;
let winFails = 0;

/**
 * The reuse rule, over the module's one cached table. `mustHold` are pids the caller expects in
 * the table (the sessions it is about to look up): one of them missing makes the table stale
 * after WIN_RESCAN_MS instead of WIN_TABLE_MS. The reader and the clock are parameters so the
 * rule is tested without a process table.
 */
export function cachedPpidTable(mustHold: readonly number[], read: () => Promise<Table> = readPpidTable, now: () => number = Date.now): Promise<Table> {
  const t = now();
  const age = winTable ? t - winTable.at : Infinity;
  const map = winTable?.map;
  const failedWait = Math.min(WIN_RESCAN_MS * 2 ** Math.max(0, winFails - 1), WIN_TABLE_MS);
  const stale = age > WIN_TABLE_MS
    || (!!map && map.size === 0 && age > failedWait)
    || (age > WIN_RESCAN_MS && !!map && map.size > 0 && mustHold.some((pid) => !map.has(pid)));
  if (!winTable || stale) {
    const entry: Entry = { at: t, p: read() };
    entry.p.then((m) => { entry.map = m; winFails = m.size ? 0 : winFails + 1; }, () => { /* never rejects */ });
    winTable = entry;
  }
  return winTable.p;
}

/**
 * Keep a table a caller just read fresh (readPpidTable) as the cached one, so the next readers reuse it instead
 * of scanning again. The tab ledger's feed reads fresh to confirm a new binding (#63); when that fresh table
 * refutes the binding, the old cached table would offer the same candidate on every 3-second tick until it
 * expired, each tick paying a full scan. An empty (failed) read is never kept.
 */
export function primePpidTable(map: Table, now: () => number = Date.now): void {
  if (map.size === 0) return;
  winTable = { at: now(), p: Promise.resolve(map), map };
  winFails = 0;
}

/** Forget the cached table: the next read scans. Called after Glass closes a terminal or kills a session. */
export function invalidatePpidTable(): void { winTable = undefined; winFails = 0; }

/** pid → ppid: `ps`, fresh, on macOS and Linux; on Windows the cached PowerShell table (see above). */
export function ppidTable(mustHold: readonly number[] = [], platform: NodeJS.Platform = process.platform): Promise<Table> {
  return platform === 'win32' ? cachedPpidTable(mustHold) : readPpidTable();
}

/** One read of the process table, uncached: `ps` on macOS and Linux, PowerShell on Windows (no `ps` there). Empty when it fails. */
export function readPpidTable(): Promise<Table> {
  return new Promise((resolve) => {
    const none: Table = new Map();
    try {
      if (process.platform === 'win32') {
        execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WIN_PPID_COMMAND],
          { maxBuffer: 8 * 1024 * 1024, timeout: 10000, windowsHide: true },
          (err, out) => resolve(!err && out ? parseWinPpidTable(String(out)) : none));
        return;
      }
      execFile('ps', ['-axo', 'pid=,ppid='], { maxBuffer: 8 * 1024 * 1024, timeout: 5000 },
        (err, out) => resolve(!err && out ? parsePpidTable(String(out)) : none));
    } catch { resolve(none); }
  });
}

/**
 * POSIX: pid → controlling terminal (`ttys020`, `pts/3`, `?`) for every process, read fresh, for the
 * kill's "is this shell idle?" (rituals/endedTabs runningIn). Windows: always empty. Unreadable:
 * empty, and the caller falls back to "any child is running".
 */
export function readTtyTable(): Promise<Map<number, string>> {
  return new Promise((resolve) => {
    const out = new Map<number, string>();
    if (process.platform === 'win32') { resolve(out); return; }
    try {
      execFile('ps', ['-axo', 'pid=,tty='], { maxBuffer: 8 * 1024 * 1024, timeout: 5000 }, (err, txt) => {
        if (!err && txt) {
          for (const line of String(txt).split('\n')) {
            const m = line.trim().match(/^(\d+)\s+(\S+)$/);
            if (m) out.set(Number(m[1]), m[2]);
          }
        }
        resolve(out);
      });
    } catch { resolve(out); }
  });
}
