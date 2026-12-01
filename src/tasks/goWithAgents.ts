import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { vaultRoot } from '../home/vault';
import { launchSpawn, launchCommandInNewSession } from '../rituals/runner';
import { parseAgentSection } from './agentParse';
import { t } from '../i18n';

/**
 * Newest `YYYY-MM-DD.md` under `<vault>/01 - calendar/YYYY-MM/`, **ignoring
 * future-dated notes** (e.g. `/7plan` skeletons for the days ahead). We want the
 * most recent *actual* daily note to read agent suggestions from, not a plan.
 */
function latestDailyNote(): string | undefined {
  const v = vaultRoot();
  if (!v) return undefined;
  const cal = path.join(v, '01 - calendar');
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  let months: string[];
  try {
    months = fs.readdirSync(cal).filter((d) => /^\d{4}-\d{2}$/.test(d)).sort();
  } catch {
    return undefined;
  }
  for (const m of months.reverse()) {
    let files: string[];
    try {
      files = fs
        .readdirSync(path.join(cal, m))
        .filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f) && f.slice(0, 10) <= today)
        .sort();
    } catch {
      continue;
    }
    if (files.length) return path.join(cal, m, files[files.length - 1]);
  }
  return undefined;
}

/** How many agent suggestions the latest daily note lists (for the Home badge). */
export function countAgentSuggestions(): number {
  const note = latestDailyNote();
  if (!note) return 0;
  try {
    return parseAgentSection(fs.readFileSync(note, 'utf8')).length;
  } catch {
    return 0;
  }
}

/** Read the latest daily note's agent suggestions and spawn the chosen ones. */
export async function goWithAgents(): Promise<void> {
  const note = latestDailyNote();
  if (!note) { void vscode.window.showInformationMessage(t('AIOS Glass: no daily note found.')); return; }

  let md: string;
  try {
    md = fs.readFileSync(note, 'utf8');
  } catch {
    void vscode.window.showWarningMessage(t('AIOS Glass: could not read the daily note.'));
    return;
  }

  const suggestions = parseAgentSection(md);
  if (!suggestions.length) {
    void vscode.window.showInformationMessage(`${t('AIOS Glass: no agent suggestions in')} ${path.basename(note)}.`);
    return;
  }

  // Multi-select (all pre-checked): each selected task spawns its agent in its
  // OWN new terminal. Unlike "Launch an agent" (wear one hat in-session), this
  // dispatches many parallel workers — you can't wear multiple hats at once —
  // so it always opens a terminal per task.
  const picks = await vscode.window.showQuickPick(
    suggestions.map((s) => ({ label: s.task || s.agents[0] || s.command || t('task'), description: s.agents.length ? s.agents.join(' / ') : (s.command ?? ''), detail: s.raw, picked: true, s })),
    {
      title: `${t('Go with agents —')} ${path.basename(note, '.md')}`,
      placeHolder: t('Each spawns its agent in its own terminal — uncheck any to skip'),
      canPickMany: true,
      matchOnDetail: true,
    }
  );
  if (!picks || picks.length === 0) return;

  /* Only a line that actually launched is stamped: a refused one (a name the spawn wrapper does
     not accept, a line holding a control character) keeps its place in the count. */
  const launched = new Set<typeof picks[number]>();
  for (const p of picks) {
    const s = p.s;
    if (s.agents.length) {
      if (await launchSpawn(s.agents[0], s.task)) launched.add(p);                     // agent-routed → spawn the first-listed worker
    } else if (s.command) {
      if (await launchCommandInNewSession(s.command, s.arg, s.task)) launched.add(p);  // command-routed (e.g. ingest) → its own session
    }
  }

  // Mark each spawned line in the note (\u{1F680} = in flight): the badge count drops
  // immediately (calendar watcher refires postState) and the daily note records
  // that an agent has the ball. Mechanical bookkeeping; the ledger still owns
  // the real done-marking (~~strike~~ \u{2705}) when the work actually completes.
  try {
    let cur = fs.readFileSync(note, 'utf8');
    for (const p of picks) {
      if (!launched.has(p)) continue;
      const idx = cur.indexOf(p.s.raw);
      if (idx >= 0 && !p.s.raw.includes('\u{1F680}')) {
        cur = cur.slice(0, idx) + p.s.raw + ' \u{1F680}' + cur.slice(idx + p.s.raw.length);
      }
    }
    fs.writeFileSync(note, cur);
  } catch { /* best effort — the count simply stays until the ledger marks it */ }
}
