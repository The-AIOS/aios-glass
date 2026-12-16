import * as vscode from 'vscode';
import { readPpidTable } from '../agents/ppidTable';
import { findAgentTerminal, launchPrimary } from '../rituals/runner';
import { listOperatorSessions } from '../agents/running';
import { primaryName } from '../home/vault';
import { newCloseWatch, closeWatchStep, watchKey } from './closeWatch';
import { isBlockedStatus } from '@the-aios/surface-core/attention';
import { t } from '../i18n';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

interface Pick extends vscode.QuickPickItem {
  term?: vscode.Terminal;
  agentName?: string;
  /** The session's identity (watchKey): names are not unique, so nothing is keyed by them. */
  key?: string;
  action?: 'closeday' | 'kill';
}

/**
 * Map a session's registry status → a colored dot + a word, mirroring the running card's
 * statusInfo (home.js). The dot is an EMOJI, not a ThemeIcon+ThemeColor: QuickPick renders
 * item icons monochrome (it ignores the color), so a colored ThemeIcon showed every dot grey.
 * An emoji carries its own color, so it reads true in the picker AND in the multi-select input.
 */
function statusView(raw: string): { dot: string; word: string } {
  const st = (raw || '').toLowerCase();
  if (st === 'busy' || st === 'working' || st === 'running') return { dot: '🟡', word: t('working') };
  if (isBlockedStatus(st)) return { dot: '🔵', word: t('needs input') };
  if (/error|fail|crash/.test(st)) return { dot: '🔴', word: t('error') };
  return { dot: '🟢', word: '' }; // idle / ready — the green dot says it, no word needed
}

/**
 * "Close all" as a SELECTOR. A grouped multi-select picker of every live Claude session in this
 * window; you confirm which to wrap up + two optional post-actions. Each picked session runs
 * `/aios:close-session --auto` (non-interactive) — captures ITSELF race-safe (vault → locked
 * merge-append · project → its own report in ~/aios/.claude/ · every commit via aios-commit)
 * and returns to idle.
 *
 * Design (per operator testing):
 *   • **All sessions selected by default** (including active + primary) — uncheck any to keep it open.
 *   • Each row shows the running-card status **color dot** (🟢 idle · 🟡 working · 🔵 needs-input · 🔴 error).
 *     We iterate the AGENT registry (which carries the real status + pid) and resolve each to its
 *     terminal by pid ancestry — a terminal's DISPLAY name often differs from the session name, so a
 *     name-keyed status lookup showed every dot grey.
 *   • Two OPTIONAL post-actions (default off): run close-day (in your primary session — opens it
 *     if it isn't live) and kill the terminals (disposes every SELECTED terminal EXCEPT your primary).
 *   • KILL = the trash-icon path: term.dispose() (SIGHUP → claude + respawn loop + shell). Only your
 *     primary is spared; and each is disposed only AFTER it finishes capturing (busy→idle watch;
 *     a session that stops to ask for a permission is `waiting`, not finished, and is left open).
 *
 * THIS button is the canonical "close all" surface. (There is no /close-all CLI command — it was retired
 * because a CLI session can't inject prompts into sibling terminals; only the extension owns them, so the
 * broadcast lives here.) The three pieces, sharply:
 *   • aios-commit  — the commit PRIMITIVE (race-safe attribution; every commit goes through it).
 *   • this button  — the BROADCAST: fires /aios:close-session --auto in each picked session.
 *   • /close-day   — the CONSOLIDATOR (run once): harvests every session's own surface → one daily note.
 * Why it's race-safe: each close-session writes to a DIFFERENT place — a vault session merge-appends its
 * block under a per-file lock; a project session writes its own ~/aios/.claude/session-report-{date}-
 * {project}-{session}.md — so no shared file is contended, and /close-day is the single writer of the
 * observed-context files. Contract mirrored in plugins/aios/commands/{close-session,close-day}.md.
 */
export async function closeAll(): Promise<void> {
  const primary = primaryName();
  const isPrimary = (name: string) => !!primary && name === primary;

  // Agent-first: the session registry carries the CORRECT status + pid. Resolve each agent to its
  // terminal in THIS window via pid-ancestry (findAgentTerminal) — never by a name that merely
  // resembles it (an exact name counts only if the process table cannot be read at all).
  // Keep only sessions whose terminal is here, i.e. ones we can actually drive.
  let agents: Awaited<ReturnType<typeof listOperatorSessions>> = [];
  try { agents = await listOperatorSessions(); } catch { /* best-effort */ }
  const resolved: { key: string; name: string; status: string; term: vscode.Terminal }[] = [];
  /* One fresh table for every session (this captures and closes them): one scan, not one per session. */
  const fresh = agents.length ? await readPpidTable() : new Map<number, number>();
  for (const a of agents) {
    const term = await findAgentTerminal(a.name, a.pid, 'act', fresh);
    if (term) resolved.push({ key: watchKey(a), name: a.name, status: a.status, term });
  }
  if (resolved.length === 0) {
    vscode.window.showInformationMessage(t('Close sessions: no live Claude sessions found in this window.'));
    return;
  }

  const items: Pick[] = [];
  items.push({ label: t('Sessions'), kind: vscode.QuickPickItemKind.Separator });
  for (const r of resolved) {
    const sv = statusView(r.status);
    const badges = [isPrimary(r.name) ? t('primary') : '', sv.word].filter(Boolean).join(' · ');
    items.push({ term: r.term, agentName: r.name, key: r.key, label: `${sv.dot} ${r.name}`, description: badges, picked: true }); // ALL selected by default
  }
  items.push({ label: t('After closing (optional)'), kind: vscode.QuickPickItemKind.Separator });
  items.push({ action: 'closeday', label: t('Run /close-day'), description: t('consolidate — runs in your primary session (opens it if needed)'), picked: false });
  items.push({ action: 'kill', label: t('Kill the terminals'), description: t('dispose every selected terminal except your primary session'), picked: false });

  const chosen = (await vscode.window.showQuickPick(items, {
    canPickMany: true,
    title: t('Close which sessions? Each runs /close-session (auto).'),
    placeHolder: t('All selected by default — uncheck any to keep open.'),
  })) as Pick[] | undefined;
  if (!chosen) return;

  const picks = chosen.filter((p) => p.term && p.agentName && p.key) as Pick[];
  const sessions = picks.map((p) => p.term!);
  if (sessions.length === 0) { vscode.window.showInformationMessage(t('No sessions selected.')); return; }
  const doCloseDay = chosen.some((p) => p.action === 'closeday');
  const doKill = chosen.some((p) => p.action === 'kill');
  // Kill scope: every SELECTED session EXCEPT the primary (never killed, even if selected).
  // Keyed by session id; the name rides along only for the timeout notice.
  const killTerms = new Map<string, { name: string; term: vscode.Terminal }>();
  if (doKill) for (const p of picks) if (!isPrimary(p.agentName!)) killTerms.set(p.key!, { name: p.agentName!, term: p.term! });

  // The primary's live terminal (regardless of whether it was selected) — where /close-day runs.
  const primaryTerm = resolved.find((r) => isPrimary(r.name))?.term;

  // 1. broadcast the non-interactive capture to each selected session
  for (const term of sessions) { term.show(false); term.sendText('/aios:close-session --auto', true); }
  vscode.window.showInformationMessage(t('Closing {0} session(s)…').replace('{0}', String(sessions.length)));

  // 2. watch each finish (busy→idle, or gone), dispose the scoped ones, then optional close-day in primary
  void (async () => {
    await watchSessionsDone(picks.map((p) => p.key!), killTerms);
    if (doCloseDay) {
      if (primaryTerm) { primaryTerm.show(); primaryTerm.sendText('/aios:close-day', true); }
      else { await launchPrimary(primary); vscode.window.showInformationMessage(t('Opened your primary session — run /aios:close-day there to consolidate.')); }
    }
  })();
}

/**
 * Wait for each watched session (by session id) to finish its --auto capture, then dispose the
 * ones in `killTerms` (the trash-icon equivalent: term.dispose() SIGHUPs claude + respawn loop +
 * shell). The decision is closeWatchStep's: finished = seen busy and now idle; `waiting` is the
 * session asking for the operator, so it keeps being watched. A session that vanished from the
 * registry, or never completes the cycle within the window, is NOT auto-disposed (safer to leave
 * it than risk killing mid-capture). Never disposes anything not in killTerms.
 */
async function watchSessionsDone(keys: string[], killTerms: Map<string, { name: string; term: vscode.Terminal }>): Promise<void> {
  const watch = newCloseWatch(keys);
  const pendingKill = new Set(killTerms.keys());
  const deadline = Date.now() + 180_000; // 3 min ceiling
  await sleep(2000); // grace so close-session can start (the session goes busy)

  while (watch.watching.size > 0 && Date.now() < deadline) {
    let sessions: Awaited<ReturnType<typeof listOperatorSessions>> = [];
    try { sessions = await listOperatorSessions(); } catch { /* unreadable: every session reads as gone, and gone is never disposed */ }
    for (const key of closeWatchStep(watch, sessions).finished) {
      if (pendingKill.delete(key)) killTerms.get(key)?.term.dispose();
    }
    if (watch.watching.size > 0) await sleep(1500);
  }

  if (pendingKill.size > 0) {
    vscode.window.showWarningMessage(
      t('Kill-after timed out (never saw close-session finish) for: {0}. Close them manually if you want.')
        .replace('{0}', [...pendingKill].map((k) => killTerms.get(k)?.name ?? k).join(', ')),
    );
  }
}
