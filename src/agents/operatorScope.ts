import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { frameworkRoot } from '../home/vault';
import { sessionScope } from '../home/config';
import { busLogPath } from '../bus/busSent';
import { identityNamesIn } from '@the-aios/surface-core/sessionName';
import { busNamesFrom, type SessionScope } from './sessionScope';
import { appWorkspaceFolders, scopeRoots, sessionsUnder } from './scopeRoots';
import { ppidTable } from './ppidTable';
import { setScopeSource, type RunningAgent } from './running';
import { swallow } from '../log';

/**
 * The operator's scope for THIS window, as the App builds its own (src/main/aios.ts sessionScope):
 *  - "open in one of my panes" is, in Glass, a session whose process descends from the shell of a
 *    terminal of this window;
 *  - primaries: USER.md's Identity table; bus names: ~/.aios/bus-sent.jsonl, last 14 days;
 *  - roots: the framework, the App's workspace folders, and the folders open in this window.
 * So what is shared shows in every window, and each window adds its own tabs and folders. Two
 * windows with different folders can count differently. Rebuilt at most every 1.5 s, as in the App.
 */
let cache: { at: number; key: string; scope: SessionScope } | undefined;

/** Session ids whose process descends from the shell of a terminal of this window. */
export async function sessionsInMyTabs(all: readonly RunningAgent[]): Promise<Set<string>> {
  if (!all.length || !vscode.window.terminals.length) return new Set();
  const shells = new Set((await Promise.all(vscode.window.terminals.map((t) => t.processId))).filter((p): p is number => !!p));
  if (!shells.size) return new Set();
  /* The shared reader (agents/ppidTable): `ps`, fresh, on macOS and Linux; on Windows one cached
     PowerShell table for every walk, so the scope adds no CIM scan of its own (the App's #131).
     Empty when it cannot be read: no tab membership then, and the other rules still apply. */
  return sessionsUnder(all, shells, await ppidTable(all.map((a) => a.pid)));
}

let pending: { key: string; p: Promise<SessionScope> } | undefined;

async function buildScope(all: readonly RunningAgent[]): Promise<SessionScope> {
  const fw = frameworkRoot();
  const windowFolders = (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath);
  const shellPids = (await Promise.all(vscode.window.terminals.map((t) => t.processId))).filter((p): p is number => !!p);
  const key = `${fw ?? ''}|${windowFolders.join('|')}|${all.map((a) => a.pid).join(',')}|${shellPids.join(',')}`;
  if (cache && cache.key === key && Date.now() - cache.at < 1500) return cache.scope;
  // The attention bar and the Home poll can ask at the same moment: one build serves both.
  if (pending && pending.key === key) return pending.p;
  const p = build(all, fw, windowFolders, key).finally(() => { if (pending?.p === p) pending = undefined; });
  pending = { key, p };
  return p;
}

async function build(all: readonly RunningAgent[], fw: string | undefined, windowFolders: string[], key: string): Promise<SessionScope> {
  let primaries = new Set<string>();
  try { if (fw) primaries = identityNamesIn(fs.readFileSync(path.join(fw, 'USER.md'), 'utf8')); } catch { /* no USER.md */ }
  let busNames = new Set<string>();
  try { busNames = busNamesFrom(fs.readFileSync(busLogPath(), 'utf8'), Math.floor(Date.now() / 1000)); } catch { /* none yet */ }
  const scope: SessionScope = {
    paneSessionIds: await sessionsInMyTabs(all),
    primaries,
    busNames,
    roots: scopeRoots(fw, appWorkspaceFolders(fw), windowFolders),
    caseInsensitive: process.platform !== 'linux',
  };
  cache = { at: Date.now(), key, scope };
  return scope;
}

/**
 * Call once from activate(): from then on every list of the operator's sessions follows the
 * `aiosGlass.sessionScope` setting, read at each list so the cog choice applies at once:
 * 'all' (the default) applies no scope and lists every session, as Glass always did; 'app' applies
 * this window's scope, as the App does.
 */
export function initOperatorScope(): void {
  setScopeSource((all) => (sessionScope() === 'app'
    ? buildScope(all).catch((e: unknown) => { swallow('operatorScope', e); throw e; })
    : Promise.resolve(undefined)));
}
