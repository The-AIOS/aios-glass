import { sweepHandoffDirs } from './bus/handoffDir';
import { supersededName, supersededBody, SUPERSEDED_SUFFIX, SUPERSEDED_KEEP_MS, batchedName, batchedBody, BATCHED_SUFFIX, ARCHIVE_MODE } from '@the-aios/surface-core/supersede';
import { sessionKey } from '@the-aios/surface-core/nameMatch';
import { busTargetName } from './bus/busTarget';
import { queueTurn, stampAge, parseClaim as parseClaimQ, withQueuedAt, queuedAtOf, isQueuedDelivery, supersedes, batchFor, batchText, batchMarker, batchDelivery, batchRetires, writtenName, type QueuedSend } from '@the-aios/surface-core/sendQueue';
import { buildInboxReadme, shouldWrite as shouldWriteReadme } from '@the-aios/surface-core/inboxReadme';
import { cleanFrom } from '@the-aios/surface-core/contract4';
import { normalizeVerb as normalizeVerbQ } from '@the-aios/surface-core/busVerbs';
import { contract4Fields, contract4LaunchArgs } from '@the-aios/surface-core/contract4';
import { recordTyped } from './bus/busSent';
import { TranscriptSince } from './bus/transcriptSince';
import { unsupportedFieldReason, appPreferredGroup } from './bus/unsupportedFields';
import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { execFileSync } from 'child_process';
import { claudeBin, runRitual, launchAios, launchSkill, runRitualPicker, launchResume, launchKill, revealAgentTerminal, findAgentTerminal, disposeAgentTerminal, killGuardedDispose, closeSessionInTerminal, interruptSessionTerminal, sendToSession, spillIfLong, askAios, launchPrimary, launchSpawn, launchResumeSession, resumeIdFor, currentNameIfStale, warmResumeIndex, launchAccountSwap, swapAccount, launchClaude, runInPrimarySession, runInActiveClaude, terminalHasClaude, initTabLedger } from './rituals/runner';
import { normalizeVerb } from '@the-aios/surface-core/busVerbs';
import { parsePresenceRecord, presenceVerdict, mayRetract } from '@the-aios/surface-core/presence';
import { addSessionNote, getSessionNotes, deleteSessionNote } from './agents/sessionNotes';
import { openDailyNote } from './home/calendar';
import { localIso } from './home/dayOpen';
import { runFrequentTask, openFrequentMenu, listFrequentTasks } from './tasks/frequent';
import { listRoutines, runRoutine } from './tasks/routines';
import { runReports } from './tasks/reports';
import { goWithAgents } from './tasks/goWithAgents';
import { closeAll } from './tasks/closeAll';
import { primaryName, contextDir, ContextKind } from './home/vault';
import { AiosCommand, resolveCommandsDir, discoverCommands, configuredFrameworkPath } from './aios/commands';
import { mentionsSetting, USER_ONLY_SETTINGS } from './aios/frameworkSetting';
import { HomeViewProvider } from './home/homePanel';
import { FilesViewProvider } from './files/filesView';
import { spawnAgentFlow, spawnWorker } from './agents/spawn';
import { Agent, discoverAgents, iconForAgent } from './agents/agents';
import { Capability, skillsPicker, discoverSkills } from './capabilities/capabilities';
import { companyAction, collaborateAction } from './spaces/spacesActions';
import { openConfigMenu } from './home/configMenu';
import { TERMINAL_OPTIONS, setTerminalMode, syncGlassToWorkbench, themePref, currentAnthropicAccount, rotationRuleNow } from './home/config';
import { createCustom, CreateKind, CREATE_KINDS } from './create/create';
import { listRunningAgents, listOperatorSessions, isOperatorSession, type RunningAgent } from './agents/running';
import { LimitFollower, LIMIT_TICK_MS, limitText, writeResume } from './agents/limitRotate';
import { claudeConfigDir, claudeDirForDocs } from './agents/claudeDir';
import { createAttentionBar } from './agents/attentionBar';
import { decideSend, safeNeedle, holdPathFor, undeliveredPathFor, isHoldPath, HOLD_SUFFIX,
  INBOX_CONTRACT, claimVerdict, canAdoptHold, parseClaim, shouldReleaseForSibling, shouldWriteDoc,
  TIMINGS, countDeliveries, verifyVerdict, decideAfterVerifyMiss, isDeliverable, maxAttemptsFor,
  triedBy, withTried, fulfillerId, processTreeRoot, type Surface } from '@the-aios/surface-core/sendQueue';
import { byteLength, needsPointer } from '@the-aios/surface-core/busPayload';
import { swallow, logChannel, log } from './log';
import { initGlassState } from './state';
import { initOperatorScope, sessionsInMyTabs } from './agents/operatorScope';
import { killReport, killLeftOpen } from './rituals/endedTabs';
import { frameworkRoot, frameworkPathAsWritten } from './home/vault';
import { openRootList } from './core/openRoots';
import { isRemoteControlSend, remoteControlSettle } from './core/remoteControl';
import { aiosPlugins, typedTextRefusal, firstPromptRefusal } from './core/busText';
import { ambiguousReason, ambiguousAfterTypedReason } from '@the-aios/surface-core/nameResolve';
import { landedBeforeRetype } from '@the-aios/surface-core/sendGuards';
import { sendGate } from './core/sendGate';
import { lookAtBox, watchBoxes } from './bus/boxWatch';
import { modelField, tierField, type WorkerModel } from './core/workerModel';
import { resolveTier } from './home/resolveTier';
import { initI18n, t } from './i18n';
import { decideOpen, readChecked, rememberDecided, prepareRoots, type DecidedOpen, type PreparedRoot } from '@the-aios/surface-core/openRequest';
import { ASSET_EXT } from '@the-aios/surface-core/readClass';
import { SnapshotFs, SNAPSHOT_SCHEME, tabUri, snapshotTabs } from './bus/openSnapshot';
import { startInboxSweep, addresseeRunning, unclaimedReason } from './bus/inboxSweep';
import { plainTerminalEnv } from './core/terminalEnv';

// The AIOS operating manual lives on the website (theme-aware reader + PDF
// download) at the `#manual` section of the homepage — there is no standalone
// `/manual` route (it was folded into the 5-act homepage). Update here if the
// site IA changes.
const MANUAL_URL = 'https://www.the-aios.com/#manual';

const DOC_FILES: Record<string, string> = {
  cheatsheet: 'CHEATSHEET.md',
  intent: 'INTENT.md',
  user: 'USER.md',
  tools: 'TOOLS.md',
  readme: 'README.md'
};

/** Compact "when jotted" for the post-it viewer — relative for the same day (notes
 *  are short-lived: they die at kill), an absolute date once older. 0 → unknown. */
function noteWhen(ts: number): string {
  if (!ts) return '';
  const mins = Math.round((Date.now() - ts) / 60000);
  if (mins < 1) return t('just now');
  if (mins < 60) return `${mins}m`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return new Date(ts).toLocaleDateString();
}


const snapshots = new SnapshotFs();

/**
 * #89: `aiosGlass.frameworkPath` and `aiosGlass.claudeCommand` are machine-scoped, so a workspace's value is ignored
 * (aios/frameworkSetting). A workspace whose settings still set one gets one notice for it. Read as text from each folder's
 * `.vscode/settings.json` and the `.code-workspace` file, because VS Code no longer reports the ignored value. Best
 * effort: an unreadable file says nothing.
 */
function noticeWorkspaceUserOnlySettings(): void {
  const files = (vscode.workspace.workspaceFolders ?? [])
    .filter((f) => f.uri.scheme === 'file')
    .map((f) => path.join(f.uri.fsPath, '.vscode', 'settings.json'));
  const wsFile = vscode.workspace.workspaceFile;
  if (wsFile && wsFile.scheme === 'file') files.push(wsFile.fsPath);
  const texts = files.map((f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } });
  for (const s of USER_ONLY_SETTINGS) {
    if (texts.some((x) => mentionsSetting(x, s.key))) void vscode.window.showWarningMessage(t(s.notice));
  }
}

export function activate(context: vscode.ExtensionContext): void {
  sweepHandoffDirs();   // aios#231: handoff folders older than a day
  // Banner so the diagnostics channel is never blank — an empty Output pane
  // reads as "broken", not "healthy". Everything below the banner is a failure.
  initI18n(context.extensionUri); // host-string translator (popups follow aiosGlass.language)
  const version = (context.extension.packageJSON as { version?: string }).version ?? '?';
  log(`AIOS Glass ${version} activated. This channel records ACTION FAILURES (a click that did nothing, a failed launch, a state write error). Nothing below this line = everything is healthy.`);
  noticeWorkspaceUserOnlySettings();   // #89
  watchBoxes(context, claudeBin);   // aios-app#433: before any session starts, or its first output is missed

  const home = new HomeViewProvider(context.extensionUri);
  initGlassState(context); // tasks/routines state: vault file, globalState as migration source
  initOperatorScope();     // which sessions are the operator's: the App's scope, per window
  initTabLedger(context);  // which session each terminal last held, so a kill can close a tab an ended session left
  /* Contract 5: a file a session asked to open is a read-only snapshot served from here. */
  context.subscriptions.push(
    vscode.workspace.registerFileSystemProvider(SNAPSHOT_SCHEME, snapshots, {
      isCaseSensitive: true,
      isReadonly: new vscode.MarkdownString(t('A session opened this file, so it is read only here. To write in it, use "Open to edit" in the title bar.')),
    }),
    vscode.commands.registerCommand('aios.openSnapshotForEdit', async (arg?: vscode.Uri) => {
      /* From the title bar the snapshot's own URI arrives; from the palette, the active TAB's (an image
         snapshot has no text editor). Close THAT tab, never "the active editor": in a split view the
         operator's own file may be the active one. */
      const uri = arg ?? tabUri(vscode.window.tabGroups.activeTabGroup.activeTab);
      const snap = uri && uri.scheme === SNAPSHOT_SCHEME ? snapshots.get(uri) : undefined;
      if (!uri || !snap) { void vscode.window.showInformationMessage(t('This copy is no longer available. Open the file from the explorer.')); return; }
      /* The real file is checked again before it opens (spec, "Showing it"): a session that swapped it
         for a link to a key after the snapshot was taken must not get the key opened for editing. */
      const again = readChecked(snap.real, snap.identity, { roots: openRoots, asBytes: snap.asset });
      if (!again.ok) { void vscode.window.showWarningMessage(t('The file changed since this copy was taken, so it was not opened. Open it from the explorer if you want it.')); return; }
      const same = (x: vscode.Tab) => tabUri(x)?.toString() === uri.toString();
      const tab = snapshotTabs().find((x) => same(x) && x.group === vscode.window.tabGroups.activeTabGroup) ?? snapshotTabs().find(same);
      const column = tab?.group.viewColumn;
      /* Open first, then close the copy: closing the last tab of a group first would renumber the columns.
         Between the check and this open a session racing the click could still swap the file; the API
         opens by path, so that stays, as the spec's proportion says, outside what open decides. */
      await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(snap.real), { viewColumn: column });   // the operator's own open
      if (tab) await vscode.window.tabGroups.close(tab);
    }),
    /* A snapshot's bytes go when its tab closes. */
    vscode.window.tabGroups.onDidChangeTabs((e) => {
      /* Only when no tab shows it any more: moving a tab to another group, splitting it or reopening it
         with another editor also reports the source tab as closed. */
      for (const tab of e.closed) {
        const u = tabUri(tab);
        if (u?.scheme !== SNAPSHOT_SCHEME) continue;
        setTimeout(() => { if (!snapshotTabs().some((x) => tabUri(x)?.path === u.path)) snapshots.drop(u.path); }, 0);
      }
    }),
  );
  /* Tabs VS Code restored from the last window session point at snapshots this window never had:
     they are closed, never refilled with something else. */
  void vscode.window.tabGroups.close(snapshotTabs()).then(undefined, () => undefined);

  /* #22 — the standing "what is waiting on you" counter, and the source of truth for #23's
     jump order. An extension does not own the Dock icon, so the App's badge becomes a
     status-bar item here; the DEFINITIONS behind both are the same byte-identical
     core/attention.ts (pinned by ATTENTION_SHA in both repos). Created BEFORE the command
     registrations because `aios.nextWaiting` closes over it. */
  const attention = createAttentionBar(context);
  context.subscriptions.push(attention);

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(HomeViewProvider.viewId, home, {
      webviewOptions: { retainContextWhenHidden: true }
    }),

    // Focus the docked Home view (works from the editor title-bar icon, the
    // view title bar, and the command palette — all identical).
    vscode.commands.registerCommand('aios.openHome', () => vscode.commands.executeCommand('aios.home.focus')),

    vscode.commands.registerCommand('aios.openWalkthrough', () =>
      vscode.commands.executeCommand('workbench.action.openWalkthrough', 'the-aios.aios-glass#aios.gettingStarted', false)),

    // README in the title bar (book icon) — the project's front door.
    vscode.commands.registerCommand('aios.openReadme', () => vscode.commands.executeCommand('aios.openDoc', 'readme')),

    // Operating manual — opens the AIOS manual on the website in the browser.
    // The manual is a web artifact (the-aios.com → #manual section: theme-aware
    // reader + PDF download), not a vault file, so we open it externally rather
    // than reaching into the framework. URL is the single source of truth here.
    vscode.commands.registerCommand('aios.openManual', () =>
      vscode.env.openExternal(vscode.Uri.parse(MANUAL_URL))),

    // AIOS Files — the Finder-style explorer (Vault / Framework / Workspace),
    // a persistent view beside Home; the command focuses (and expands) it.
    vscode.window.registerWebviewViewProvider(FilesViewProvider.viewId, new FilesViewProvider(context.extensionUri), {
      webviewOptions: { retainContextWhenHidden: true }
    }),
    vscode.commands.registerCommand('aios.openFiles', () =>
      FilesViewProvider.current ? FilesViewProvider.current.toggle() : vscode.commands.executeCommand('aios.files.focus')),
    vscode.commands.registerCommand('aios.filesCollapseAll', () => FilesViewProvider.current?.collapseAll()),
    vscode.commands.registerCommand('aios.filesRefresh', () => FilesViewProvider.current?.refresh()),

    vscode.commands.registerCommand('aios.companyAction', (name?: string) => companyAction(name)),
    vscode.commands.registerCommand('aios.collaborateAction', () => collaborateAction()),
    vscode.commands.registerCommand('aios.updateFramework', () => launchAios('update')),

    vscode.commands.registerCommand('aios.openConfigMenu', () => openConfigMenu()),
    vscode.commands.registerCommand('aios.terminalMode', async () => {
      const pick = await vscode.window.showQuickPick(TERMINAL_OPTIONS, { title: t('Terminal control'), placeHolder: 'ask · active' });
      if (pick) { await setTerminalMode(pick); HomeViewProvider.current?.refresh(); }
    }),
    vscode.commands.registerCommand('aios.openDoc', async (key: string, edit?: boolean) => {
      const root = frameworkRoot();
      const file = DOC_FILES[key];
      if (!root || !file) return;
      const p = path.join(root, file);
      if (!fs.existsSync(p)) {
        void vscode.window.showWarningMessage(`AIOS Glass: ${file} not found at the framework root.`);
        return;
      }
      const uri = vscode.Uri.file(p);
      if (edit) {
        const doc = await vscode.workspace.openTextDocument(uri);
        await vscode.window.showTextDocument(doc, { preview: false });
      } else {
        await vscode.commands.executeCommand('markdown.showPreview', uri);
      }
    }),
    vscode.commands.registerCommand('aios.openSource', () => vscode.commands.executeCommand('markdown.showSource')),
    // Cheatsheet — title-bar entry (no-arg wrapper around openDoc).
    vscode.commands.registerCommand('aios.cheatsheet', () => vscode.commands.executeCommand('aios.openDoc', 'cheatsheet')),
    vscode.commands.registerCommand('aios.browseContext', async (kind: ContextKind) => {
      const dir = contextDir(kind);
      if (!dir) return;
      let files: string[] = [];
      try {
        files = fs.readdirSync(dir).filter((f) => f.endsWith('.md') && f !== '_index.md').sort();
      } catch { /* dir missing */ }
      if (files.length === 0) {
        void vscode.window.showInformationMessage(`${t('AIOS Glass: no notes in')} ${kind}.`);
        return;
      }
      const labels: Record<ContextKind, string> = {
        declared: t('Declared — what you’ve told Claude'),
        observed: t('Observed — what Claude has learned'),
        projects: t('Projects')
      };
      const pick = await vscode.window.showQuickPick(
        files.map((f) => ({ label: f.replace(/\.md$/, ''), file: f })),
        { title: labels[kind], placeHolder: t('Open a note') }
      );
      if (pick) await vscode.commands.executeCommand('markdown.showPreview', vscode.Uri.file(path.join(dir, pick.file)));
    }),
    vscode.commands.registerCommand('aios.runRitualPicker', () => runRitualPicker()),
    vscode.commands.registerCommand('aios.skillsPicker', () => skillsPicker()),
    vscode.commands.registerCommand('aios.createCustom', async (kind?: CreateKind) => {
      if (!kind) {
        const pick = await vscode.window.showQuickPick(
          CREATE_KINDS.map((k) => ({ label: `${t('New')} ${k}`, value: k })),
          { title: t('Add a custom element'), placeHolder: t('Launches the AIOS builder') }
        );
        if (!pick) return;
        kind = pick.value;
      }
      await createCustom(kind);
    }),

    // Diagnostics — every swallowed action failure lands in this channel.
    vscode.commands.registerCommand('aios.showLogs', () => logChannel().show(true)),

    vscode.commands.registerCommand('aios.launchPrimary', () => launchPrimary(primaryName())),
    vscode.commands.registerCommand('aios.resume', () => launchResume()),

    // Ask AIOS — type an intent, Claude finds + runs the best-matching action in
    // a fresh session named from the intent. The panel's full-width button and
    // every picker's no-match fallback both land here.
    vscode.commands.registerCommand('aios.askAios', async () => {
      const intent = await vscode.window.showInputBox({
        title: t('Ask AIOS'),
        prompt: t('What do you need? Claude matches your ask to the right context & tools in your AIOS — and puts them to work'),
        placeHolder: t("e.g. 'prep tomorrow's investor call' · 'post about our launch'"),
        ignoreFocusOut: true,
      });
      if (intent?.trim()) askAios(intent.trim());
    }),

    // Reports: pick type + period → generate.
    vscode.commands.registerCommand('aios.reports', () => runReports()),

    // ── Keyboard-chord targets (⌘⌥G …) — small pickers/actions behind the leader ──
    vscode.commands.registerCommand('aios.newTerminal', () => { vscode.window.createTerminal({ env: plainTerminalEnv() }).show(); }),   // aios-glass#70
    vscode.commands.registerCommand('aios.minimizeCards', () => HomeViewProvider.current?.toggleCards()),
    vscode.commands.registerCommand('aios.toggleHome', () => HomeViewProvider.current?.toggleHome()),

    vscode.commands.registerCommand('aios.openToday', async () => {
      await openDailyNote(localIso(new Date()), { forcePreview: true });
    }),

    vscode.commands.registerCommand('aios.dailyPicker', async () => {
      const items: (vscode.QuickPickItem & { d: string; primary: boolean })[] = [
        { label: '$(sun) ' + t('Plan my day'), description: '/today', d: '/aios:today', primary: true },
        { label: '$(book) ' + t('Close session'), description: '/close-session', d: '/aios:close-session', primary: false },
        { label: '$(moon) ' + t('Close the day'), description: '/close-day', d: '/aios:close-day', primary: true }
      ];
      const pick = await vscode.window.showQuickPick(items, { title: t('Daily ritual'), placeHolder: t('Run a daily ritual') });
      if (!pick) return;
      if (pick.primary) await runInPrimarySession(pick.d); else await runInActiveClaude(pick.d);
    }),

    vscode.commands.registerCommand('aios.workspacesPicker', async () => {
      const items: (vscode.QuickPickItem & { id: string })[] = [
        { label: '$(organization) ' + t('Companies'), description: t('mount · sync'), id: 'companies' },
        { label: '$(live-share) ' + t('Collaboration'), description: t('shared spaces'), id: 'collab' },
        { label: '$(folder) ' + t('Projects'), description: t('your work'), id: 'projects' }
      ];
      const pick = await vscode.window.showQuickPick(items, { title: t('Workspaces') });
      if (!pick) return;
      if (pick.id === 'companies') await companyAction();
      else if (pick.id === 'collab') await collaborateAction();
      else await vscode.commands.executeCommand('aios.browseContext', 'projects');
    }),

    vscode.commands.registerCommand('aios.personalizationsPicker', async () => {
      const items: (vscode.QuickPickItem & { key: string })[] = [
        { label: 'INTENT.md', description: t('autonomy · trust'), key: 'intent' },
        { label: 'USER.md', description: t('identity · settings'), key: 'user' }
      ];
      const pick = await vscode.window.showQuickPick(items, { title: t('Personalizations') });
      if (pick) await vscode.commands.executeCommand('aios.openDoc', pick.key);
    }),

    vscode.commands.registerCommand('aios.contextPicker', async () => {
      const items: (vscode.QuickPickItem & { ck: string })[] = [
        { label: t('Declared'), description: t('what you told Claude'), ck: 'declared' },
        { label: t('Observed'), description: t('what Claude has learned'), ck: 'observed' }
      ];
      const pick = await vscode.window.showQuickPick(items, { title: t('Context — about you') });
      if (pick) await vscode.commands.executeCommand('aios.browseContext', pick.ck);
    }),

    /* #23 — jump to the next session waiting on you. The terminal list deliberately never
       reorders itself on a state change (spatial memory beats sorting), which is exactly why
       walking it is the thing this replaces. `blocked()` is already oldest-first, so pressing
       this repeatedly walks the queue in the order it should actually be answered. Starting
       AFTER the active terminal is what makes a second press go somewhere. */
    vscode.commands.registerCommand('aios.nextWaiting', async () => {
      const waiting = attention.blocked();
      if (!waiting.length) { void vscode.window.showInformationMessage(t('AIOS Glass: nothing is waiting on you.')); return; }
      const cur = vscode.window.activeTerminal?.name ?? '';
      const at = waiting.findIndex((a) => a.name === cur);
      const next = waiting[(at + 1) % waiting.length];
      await revealAgentTerminal(next.name, next.pid);
    }),

    vscode.commands.registerCommand('aios.runningPicker', async () => {
      const sessions = await listOperatorSessions();
      const sessionNames = new Set(sessions.map((a) => a.name));
      type RunItem = vscode.QuickPickItem & { rk: 'session' | 'terminal'; name?: string; pid?: number; term?: vscode.Terminal };
      /* #23: blocked sessions first, oldest first, each naming WHAT it waits for. The list is
         a queue to work through, so its order is the order to answer in — unlike the terminal
         strip, which must keep its positions. */
      const rank = (a: typeof sessions[number]): number => (a.status === 'waiting' ? 0 : 1);
      const since = (a: typeof sessions[number]): number => a.statusUpdatedAt ?? a.updatedAt ?? 0;
      const ordered = [...sessions].sort((x, y) => rank(x) - rank(y) || since(x) - since(y));
      const items: RunItem[] = ordered.map((a) => ({
        label: `${a.status === 'waiting' ? '$(bell-dot)' : '$(server-process)'} ${a.name}`,
        description: a.status === 'waiting'
          ? `${t('waiting on you')}${a.waitingFor ? ' · ' + a.waitingFor : ''}`
          : (a.status || t('session')),
        rk: 'session', name: a.name, pid: a.pid,
      }));
      for (const term of vscode.window.terminals) {
        if (sessionNames.has(term.name)) continue;
        if (await terminalHasClaude(term)) continue;
        items.push({ label: `$(terminal) ${term.name}`, description: t('terminal'), rk: 'terminal', term });
      }
      if (!items.length) { void vscode.window.showInformationMessage(t('AIOS Glass: nothing running.')); return; }
      const pick = await vscode.window.showQuickPick<RunItem>(items, { title: t('Running — sessions & terminals'), placeHolder: t('Arrows to navigate · type to filter · Enter to reveal') });
      if (!pick) return;
      if (pick.rk === 'session' && pick.name) await revealAgentTerminal(pick.name, pick.pid);
      else pick.term?.show();
    }),

    // Frequent tasks (intent-first): the editable menu, + direct run by id.
    vscode.commands.registerCommand('aios.frequentMenu', () => openFrequentMenu()),
    vscode.commands.registerCommand('aios.frequentTask', (id?: string) => {
      if (typeof id === 'string') return runFrequentTask(id);
    }),

    // Friendly onboarding companion — spawn the onboarding-aios guide agent.
    vscode.commands.registerCommand('aios.onboarding', () => launchSpawn('onboarding-aios')),

    // Open the vault graph (Foam) from the header. Foam is optional — if it isn't
    // installed, offer to install it instead of throwing on the missing command.
    vscode.commands.registerCommand('aios.showGraph', async () => {
      if (!vscode.extensions.getExtension('foam.foam-vscode')) {
        const pick = await vscode.window.showInformationMessage('The vault graph is powered by Foam. Install it to use the graph?', 'Install Foam');
        if (pick === 'Install Foam') await vscode.commands.executeCommand('workbench.extensions.installExtension', 'foam.foam-vscode');
        return;
      }
      await vscode.commands.executeCommand('foam-vscode.show-graph');
    }),

    // One-click account swap (from the quota nudge in Sessions Running).
    vscode.commands.registerCommand('aios.swapTo', (email?: string) => {
      if (typeof email === 'string' && email) return launchAccountSwap(email);
    }),

    // Spawn the agents today's note suggests under "Agents can handle".
    vscode.commands.registerCommand('aios.goWithAgents', () => goWithAgents()),
    vscode.commands.registerCommand('aios.closeAll', () => closeAll()),

    // Reveal a running session's terminal directly (used by clicking a name in
    // the Home running-agents list). name + pid match by process-tree ancestry.
    vscode.commands.registerCommand('aios.revealAgent', (name?: string, pid?: number) => {
      if (typeof name === 'string') return revealAgentTerminal(name, typeof pid === 'number' ? pid : undefined);
    }),

    // Close a running session's terminal (kill) directly from the Home list —
    // through the kill-guard: an explicit close ALWAYS shows the 3-option
    // QuickPick (kill is destructive → predictable confirm). Refresh so the row
    // drops promptly once it's gone.
    vscode.commands.registerCommand('aios.closeAgent', async (name?: string, pid?: number) => {
      if (typeof name !== 'string') return;
      await killGuardedDispose(name, typeof pid === 'number' ? pid : undefined);
      HomeViewProvider.current?.refresh();
    }),

    // Session post-it — jot a reminder on a live session. Notes are
    // session-scoped and die at kill (harvested first by the kill-guard).
    vscode.commands.registerCommand('aios.sessionNote', async (name?: string) => {
      if (typeof name !== 'string' || !name) return;
      const existing = getSessionNotes(name);
      const note = await vscode.window.showInputBox({
        title: `${t('Note on')} ${name}`,
        prompt: existing.length
          ? `${existing.length} ${existing.length > 1 ? t('notes') : t('note')} ${t('so far — add another (dies at kill, harvested first)')}`
          : t('A reminder for this session — what did you want to do here next? (dies at kill, harvested first)'),
        placeHolder: t('e.g. review the diff before merging'),
        ignoreFocusOut: true,
      });
      if (note === undefined) return;
      await addSessionNote(name, note);
      HomeViewProvider.current?.refresh();
    }),

    // View a session's post-its — the readable side of the jot: a
    // small list of each note (text + when) with a per-item trash button to delete,
    // and an "add another" action. Opened from the 📝 count badge on a session row,
    // so notes you jotted aren't write-only. Loops so a delete/add re-renders in place.
    vscode.commands.registerCommand('aios.sessionNotesView', async (name?: string) => {
      if (typeof name !== 'string' || !name) return;
      for (;;) {
        const notes = getSessionNotes(name);
        if (!notes.length) return; // opened empty, or deleted the last one → nothing to show
        type NoteItem = vscode.QuickPickItem & { idx?: number; add?: boolean };
        const qp = vscode.window.createQuickPick<NoteItem>();
        qp.title = `${t('Notes on')} ${name}`;
        qp.placeholder = t('Session post-its — they die at kill (harvested first). Trash icon deletes one.');
        const trash: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('trash'), tooltip: t('Delete this note') };
        qp.items = [
          ...notes.map((n, i): NoteItem => ({ label: n.text, description: noteWhen(n.ts), buttons: [trash], idx: i })),
          { label: '$(add) ' + t('Add a note'), alwaysShow: true, add: true },
        ];
        // Resolve the outcome BEFORE hide() — VS Code can fire onDidHide synchronously
        // during hide(), and the first resolve wins; resolving first keeps a delete/add
        // from being overwritten by onDidHide's 'close'.
        const next = await new Promise<'deleted' | 'add' | 'close'>((resolve) => {
          qp.onDidTriggerItemButton(async (e) => {
            const idx = e.item.idx;
            if (typeof idx !== 'number') return;
            await deleteSessionNote(name, idx);
            HomeViewProvider.current?.refresh();
            resolve('deleted'); qp.hide();
          });
          qp.onDidAccept(() => { const sel = qp.selectedItems[0]; resolve(sel?.add ? 'add' : 'close'); qp.hide(); });
          qp.onDidHide(() => { resolve('close'); qp.dispose(); }); // no-op if already resolved
          qp.show();
        });
        if (next === 'deleted') continue;                                             // re-render the shorter list
        if (next === 'add') { await vscode.commands.executeCommand('aios.sessionNote', name); continue; } // add, then back to the list
        return; // dismissed / picked a note → done
      }
    }),

    // Health-card fix-its: sign in to Claude.
    vscode.commands.registerCommand('aios.login', () => launchClaude('auth login')),

    // Capture a running session (/aios:close-session) in its OWN terminal — the
    // ritual you'd want before killing it, so the session's work gets logged.
    vscode.commands.registerCommand('aios.closeSessionAgent', (name?: string, pid?: number) => {
      if (typeof name === 'string') return closeSessionInTerminal(name, typeof pid === 'number' ? pid : undefined);
    }),

    // Interrupt a working session — send Esc to its terminal (stop Claude mid-task).
    vscode.commands.registerCommand('aios.interruptAgent', (name?: string, pid?: number) => {
      if (typeof name === 'string') return interruptSessionTerminal(name, typeof pid === 'number' ? pid : undefined);
    }),

    // ⌘⌥G * — the wildcard palette: fuzzy-search EVERYTHING launchable (live
    // sessions, routines, tasks, agents, commands, skills) in one place. This is
    // the discovery surface; the per-kind chord pickers stay for muscle memory.
    // Custom discriminator is `pk` — QuickPickItem.kind is reserved for separators.
    vscode.commands.registerCommand('aios.palette', async () => {
      type PalItem = vscode.QuickPickItem & {
        pk?: 'session' | 'routine' | 'task' | 'agent' | 'command' | 'skill' | 'ask' | 'open';
        id?: string;
        name?: string;
        pid?: number;
        cmd?: AiosCommand;
        exec?: string;
      };
      const sep = (label: string): PalItem => ({ label, kind: vscode.QuickPickItemKind.Separator });
      const items: PalItem[] = [];

      const sessions = await listOperatorSessions();
      if (sessions.length) {
        items.push(sep(t('Sessions')));
        items.push(...sessions.map((s) => ({
          label: '$(terminal) ' + s.name, description: s.status || 'session', pk: 'session' as const, name: s.name, pid: s.pid,
        })));
      }
      const routines = listRoutines();
      if (routines.length) {
        items.push(sep(t('Routines')));
        items.push(...routines.map((r) => ({
          label: '$(run-all) ' + r.label,
          description: `routine · ${r.taskIds.length} tasks`,
          pk: 'routine' as const, id: r.id,
        })));
      }
      const tasks = listFrequentTasks();
      if (tasks.length) {
        items.push(sep(t('Tasks')));
        items.push(...tasks.map((t) => ({ label: '$(star) ' + t.label, description: t.hint, pk: 'task' as const, id: t.id })));
      }
      const agents = discoverAgents();
      if (agents.length) {
        items.push(sep(t('Agents')));
        items.push(...agents.map((a) => ({ label: '$(person) ' + a.name, description: a.group, detail: a.description + (a.keywords ? ' · ' + a.keywords : ''), pk: 'agent' as const, name: a.name })));
      }
      const cmds = discoverCommands();
      if (cmds.length) {
        items.push(sep(t('Commands')));
        items.push(...cmds.map((c) => ({ label: '$(terminal-bash) /aios:' + c.name, description: c.description, pk: 'command' as const, cmd: c })));
      }
      const skills = discoverSkills();
      if (skills.length) {
        items.push(sep(t('Skills')));
        items.push(...skills.map((s) => ({ label: '$(sparkle) ' + s.name, description: s.description, pk: 'skill' as const, name: s.name })));
      }

      // Help & docs — the manual lives on the website, README is the project's
      // front door; surfaced here so the palette is a single front door (we
      // don't lean on the native command palette).
      items.push(sep(t('Help & docs')));
      items.push(
        { label: '$(book) ' + t('Operating manual'), description: t('the-aios.com — read online + PDF'), pk: 'open' as const, exec: 'aios.openManual' },
        { label: '$(markdown) ' + t('README'), description: t("the project's front door"), pk: 'open' as const, exec: 'aios.openReadme' },
        { label: '$(question) ' + t('Cheatsheet'), description: t('commands · chords'), pk: 'open' as const, exec: 'aios.cheatsheet' },
        { label: '$(rocket) ' + t('Getting started'), description: t('the six-step walkthrough'), pk: 'open' as const, exec: 'aios.openWalkthrough' },
      );

      const qp = vscode.window.createQuickPick<PalItem>();
      qp.title = t('AIOS — everything');
      qp.placeholder = t('Type to find a session, routine, task, agent, command, or skill');
      qp.matchOnDescription = true;
      qp.matchOnDetail = true;
      // Semantic fallback: the picker's fuzzy match is lexical (names +
      // descriptions). When intent doesn't match words, hand the words to Claude
      // — the engine that CAN search by meaning. ONE stable item, toggled only on
      // empty↔typed (per-keystroke qp.items churn resets the highlight + flickers).
      const askItem: PalItem = { label: '$(sparkle) ' + t('Ask AIOS with what you typed'), description: t('Claude matches your ask to the right context & tools in your AIOS — and puts them to work'), alwaysShow: true, pk: 'ask' as const };
      qp.items = items;
      let hasQuery = false;
      qp.onDidChangeValue((v) => {
        const now = v.trim().length > 0;
        if (now === hasQuery) return;
        hasQuery = now;
        qp.items = now ? [...items, askItem] : items;
      });
      // Capture on accept, dispatch from onDidHide — follow-up UI (the "Run in…"
      // terminal picker, arg-hint input) opened inside onDidAccept gets dismissed
      // by this picker's own async hide/dispose focus churn.
      let go: (() => void) | undefined;
      qp.onDidAccept(() => {
        const pick = qp.selectedItems[0];
        const typed = qp.value.trim();
        if (pick && pick.pk) {
          if (pick.pk === 'session' && pick.name) { const n = pick.name, p = pick.pid; go = () => void revealAgentTerminal(n, p); }
          else if (pick.pk === 'routine' && pick.id) { const id = pick.id; go = () => void runRoutine(id); }
          else if (pick.pk === 'task' && pick.id) { const id = pick.id; go = () => void runFrequentTask(id); }
          else if (pick.pk === 'agent' && pick.name) {
            const n = pick.name;
            go = () => { const a = discoverAgents().find((x) => x.name === n); void launchAios('agent', n, { name: n, icon: iconForAgent(a ?? { name: n }), color: 'terminal.ansiCyan' }); };
          }
          else if (pick.pk === 'command' && pick.cmd) { const c = pick.cmd; go = () => void runRitual(c); } // honors arg-hint prompts
          else if (pick.pk === 'skill' && pick.name) { const n = pick.name; go = () => void launchSkill(n); }
          else if (pick.pk === 'open' && pick.exec) { const e = pick.exec; go = () => void vscode.commands.executeCommand(e); }
          else if (pick.pk === 'ask' && typed) { go = () => void askAios(typed); } // fresh session named from the intent
        }
        qp.hide();
      });
      qp.onDidHide(() => { qp.dispose(); if (go) { try { go(); } catch (e) { swallow('palette dispatch', e); } } });
      qp.show();
    }),

    // Open an observed file at the exact entry (from the "What Claude's learned"
    // card) — jumps to the specific heading line, not the top of the file.
    vscode.commands.registerCommand('aios.openLearning', async (file?: string, line?: number) => {
      if (typeof file !== 'string') return;
      const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
      const ed = await vscode.window.showTextDocument(doc, { preview: true });
      const ln = typeof line === 'number' && line >= 0 ? line : 0;
      const pos = new vscode.Position(ln, 0);
      ed.selection = new vscode.Selection(pos, pos);
      ed.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.AtTop);
    }),

    // Open a deliverable from "Recent outputs". Click = READ (md → preview,
    // html → rendered in browser + a discrete status-bar note, else → editor);
    // ⌘/Ctrl-click = open the raw SOURCE in the editor.
    vscode.commands.registerCommand('aios.openOutput', async (file?: string, source?: boolean) => {
      if (typeof file !== 'string') return;
      if (source) return vscode.commands.executeCommand('vscode.open', vscode.Uri.file(file));
      if (/\.html?$/i.test(file)) {
        // HTML can't render inside the editor — open it in the browser and say so
        // clearly (a status-bar note alone was easy to miss), with a one-click way
        // to open the raw source instead.
        await vscode.env.openExternal(vscode.Uri.file(file));
        vscode.window.setStatusBarMessage(`$(globe) Opened ${path.basename(file)} in your browser`, 4000);
        void vscode.window.showInformationMessage(`Opened ${path.basename(file)} in your browser — HTML renders outside the IDE.`, 'Open source instead')
          .then((pick) => { if (pick === 'Open source instead') void vscode.commands.executeCommand('vscode.open', vscode.Uri.file(file)); });
        return;
      }
      if (/\.md$/i.test(file)) return vscode.commands.executeCommand('markdown.showPreview', vscode.Uri.file(file));
      return vscode.commands.executeCommand('vscode.open', vscode.Uri.file(file));
    }),

    // Ingest content — ask for the source(s), then run /aios:ingest in-session.
    vscode.commands.registerCommand('aios.ingest', async () => {
      const src = await vscode.window.showInputBox({
        title: t('Ingest content'),
        prompt: t('One or more sources — URLs, file paths, or a topic (blank to be guided)'),
        placeHolder: t('e.g. https://… · ~/Downloads/notes.pdf · "the Q3 board call"'),
        ignoreFocusOut: true,
      });
      if (src === undefined) return;
      await launchAios('ingest', src.trim() || undefined);
    }),

    vscode.commands.registerCommand('aios.manageAgents', async () => {
      const running = await listOperatorSessions();
      if (running.length === 0) {
        void vscode.window.showInformationMessage(t('AIOS Glass: no running sessions detected.'));
        return;
      }
      const pick = await vscode.window.showQuickPick(
        running.map((a) => ({
          label: a.name,
          description: `pid ${a.pid}${a.spawned ? '' : ' · not spawn-managed'}`,
          agent: a
        })),
        { title: t('Running sessions'), placeHolder: t('Pick a session') }
      );
      if (!pick) return;

      const actions = [
        { label: '$(eye) ' + t('Reveal terminal'), id: 'reveal' },
        { label: '$(copy) ' + t('Copy name'), id: 'copy' },
        { label: '$(trash) ' + t('Close Terminal (Kill)'), id: 'kill' }
      ];
      const action = await vscode.window.showQuickPick(actions, { title: pick.agent.name, placeHolder: t('Action') });
      if (!action) return;
      if (action.id === 'reveal') await revealAgentTerminal(pick.agent.name, pick.agent.pid);
      else if (action.id === 'copy') { await vscode.env.clipboard.writeText(pick.agent.name); void vscode.window.showInformationMessage(t('Copied') + ` “${pick.agent.name}”.`); }
      else if (action.id === 'kill') await killGuardedDispose(pick.agent.name, pick.agent.pid); // shared kill-guard
    }),

    vscode.commands.registerCommand('aios.runRitual', (cmd: AiosCommand) => runRitual(cmd)),
    vscode.commands.registerCommand('aios.spawnAgent', (agent?: Agent) => spawnAgentFlow(agent)),
    vscode.commands.registerCommand('aios.spawnWorker', () => spawnWorker()),
    vscode.commands.registerCommand('aios.openCapability', async (cap: Capability) => {
      if (!cap?.openPath) return;
      const uri = vscode.Uri.file(cap.openPath);
      if (cap.openPath.endsWith('.md')) {
        await vscode.commands.executeCommand('markdown.showPreview', uri);
      } else {
        const doc = await vscode.workspace.openTextDocument(uri);
        await vscode.window.showTextDocument(doc, { preview: false });
      }
    }),

    vscode.commands.registerCommand('aios.setFrameworkPath', async () => {
      const current = configuredFrameworkPath();
      const value = await vscode.window.showInputBox({
        title: 'AIOS framework path',
        prompt: 'Folder containing plugins/aios/commands/  (~ is expanded)',
        value: current,
        ignoreFocusOut: true
      });
      if (value === undefined) return;
      await vscode.workspace
        .getConfiguration('aiosGlass')
        .update('frameworkPath', value, vscode.ConfigurationTarget.Global);
      HomeViewProvider.current?.refresh();
    }),

    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('aiosGlass.frameworkPath') || e.affectsConfiguration('aiosGlass.showHints') || e.affectsConfiguration('aiosGlass.showNudges') || e.affectsConfiguration('aiosGlass.theme') || e.affectsConfiguration('aiosGlass.showMemory') || e.affectsConfiguration('aiosGlass.showWeekNumbers') || e.affectsConfiguration('aiosGlass.sessionScope')) HomeViewProvider.current?.refresh();
      // Editor theme changed (⌘K⌘T or OS auto-detect) → if it's an AIOS theme, flip Glass to match.
      if (e.affectsConfiguration('workbench.colorTheme')) void syncGlassToWorkbench();
    }),
    /* With the theme on `auto`, an editor theme change (⌘K⌘T, or the OS flipping it
       through window.autoDetectColorScheme) repaints Glass live. */
    vscode.window.onDidChangeActiveColorTheme(() => { if (themePref() === 'auto') HomeViewProvider.current?.refresh(); })
  );

  // ── Spawn-inbox command bus: let AGENTS drive Glass without tripping Claude's auto-mode classifier ──
  // Recent Claude Code gates agent-invoked `spawn`/`spawn-kill` (they read as "launch/kill an
  // autonomous agent"), so an agent session can't run them itself. Instead it drops a benign
  // request file here and Glass — a user-trusted IDE extension — fulfils it natively (vscode
  // createTerminal / sendText): no osascript, no synthetic keystrokes, no classifier gate. One
  // channel, three verbs (write ~/.aios/spawn-inbox/<anything>.json):
  //   spawn (default): { "name":"<kebab>", "task":"<first prompt>", "model"|"tier":"<optional>" }
  //   kill:            { "action":"kill", "name":"<kebab>" }
  //   send:            { "action":"send", "name":"<kebab>", "prompt":"<text into that live session>" }
  // Glass consumes (deletes) the file and acts. This is how one session spawns, kills, OR
  // messages another — inter-agent orchestration through the human-trusted extension. (2026-07-23)
  /* DEV ISOLATION — two switches, both dev-only, and they are not conveniences.
   *
   * The inbox is MACHINE-GLOBAL: every surface on the machine watches the same directory and
   * any of them may claim any request. So an Extension Development Host launched for testing
   * becomes a THIRD fulfiller competing with the operator's installed Glass and installed App
   * for real work. That is not hypothetical — it is how a live brief died on 2026-07-27, claimed
   * by a dev instance and bounced until it was retired. A test that can eat production messages
   * is not a test.
   *
   *   AIOS_BUS_DISABLED=1   do not watch at all — the installed surfaces keep their inbox.
   *   AIOS_BUS_DIR=<path>   watch a throwaway directory instead, so the bus can be driven
   *                         end to end without touching the real one.
   *
   * AIOS_BUS_DIR is honoured only when NOT running as an installed extension, mirroring the
   * App's `!app.isPackaged` guard: the real inbox must never be redirectable in a shipped
   * build, or a stray environment variable silently detaches an operator from their own bus. */
  const devHost = context.extensionMode !== vscode.ExtensionMode.Production;
  const busDirOverride = (process.env.AIOS_BUS_DIR || '').trim();
  if (busDirOverride && !devHost) {
    log('spawn-inbox: ignoring AIOS_BUS_DIR in an installed build — the real inbox is not overridable');
  }
  const spawnInboxDir = busDirOverride && devHost
    ? path.resolve(busDirOverride)
    : path.join(os.homedir(), '.aios', 'spawn-inbox');
  if (busDirOverride && devHost) log(`spawn-inbox: DEV override — watching ${spawnInboxDir} instead of the real inbox`);

  /* DEAD LETTERS NEED A READER — the other half of the bus-delivery dead-letter fix.
     `.undelivered` was written honestly and read by nobody. The README's "nothing rots" is a
     promise about CONTENTION (a stuck claim never blocks another surface); it is not a promise
     about messages, and retiring a request never delivered it. So a verified-FAILED send looked
     exactly like a success to whoever sent it: one sat on disk for twenty minutes and was found
     only because somebody happened to list the directory for an unrelated reason.
     Surfaced on activation and every five minutes — in the IDE, where the operator is.
     ONCE per dead letter (app#65): the sweep used to re-log every file and re-show the warning
     every five minutes for as long as it sat on disk, which reads as a nag and buries the next
     one. A file already announced this session is skipped; a new one is announced. */
  const announcedDeadLetters = new Set<string>();
  const surfaceDeadLetters = (): void => {
    let files: string[] = [];
    try { files = fs.readdirSync(spawnInboxDir).filter((f) => f.endsWith('.undelivered') && !announcedDeadLetters.has(f)); }
    catch { return; }
    if (!files.length) return;
    for (const f of files) announcedDeadLetters.add(f);
    for (const f of files) {
      let to = '?', why = 'unrecorded';
      try {
        const j = JSON.parse(fs.readFileSync(path.join(spawnInboxDir, f), 'utf8'));
        to = String(j.name ?? '?');
        why = String(j?._undelivered?.reason ?? 'unrecorded');
      } catch { /* still report it — an unreadable dead letter is a task still owed */ }
      log(`spawn-inbox: DEAD LETTER — a message to '${to}' was never delivered: ${why} (${f})`);
    }
    const first = files[0];
    void vscode.window.showWarningMessage(
      `AIOS Glass: ${files.length} undelivered message${files.length > 1 ? 's' : ''} on the bus — the work ${files.length > 1 ? 'they asked' : 'it asked'} for did not happen.`,
      'Show me',
    ).then((pick) => {
      if (pick === 'Show me') {
        void vscode.window.showTextDocument(vscode.Uri.file(path.join(spawnInboxDir, first)));
      }
    });
  };
  try { fs.mkdirSync(spawnInboxDir, { recursive: true }); } catch { /* non-fatal */ }

  /* Announce this surface so a REQUESTER can derive where it is running.
   *
   * `~/.aios/surfaces/glass.json`, outside the inbox on purpose — the watchers claim `*.json`, so a
   * presence file in there would be read as a request. An agent that wants a worker in the surface
   * it already lives in walks its own process ancestry and compares against these pids, which is
   * why this is a pid and not a process name: Glass runs inside whatever IDE the operator uses, so
   * a name list breaks the day they switch editors.
   *
   * The pid is the EXTENSION HOST's, which is what a terminal Glass creates descends from — that is
   * the ancestor a session will actually see, not the IDE's outer Electron pid.
   *
   * Written every activation, and REMOVED on a clean deactivate (see the disposable below).
   * The liveness check remains the real defence and nothing here weakens it — a crashed extension
   * host, a SIGKILL or a yanked power cable all skip cleanup, so a reader trusting the file's
   * existence is still wrong. This only stops the directory misleading a human reading it by eye:
   * measured on a live machine 2026-09-07, a `glass.json` advertising pid 87052 — dead since
   * 2026-08-14 — sat beside a freshly-written `app.json` for three weeks. (Glass half; the
   * App shipped its side in v0.9.2.)
   *
   * DEFERS TO A LIVE INCUMBENT instead of overwriting it, via the shared decision in
   * `core/presence` — see that file for the measured failure. The short version: ownership was
   * checked on the way OUT and not on the way IN, so the record named whoever wrote last rather
   * than whoever was running, and a second window that opened late and closed early deleted the
   * record out from under the window still serving it. Here that is not an exotic case; it is
   * simply two IDE windows, which is why Glass hits it more often than the App did. */
  /* A dev host never announces presence, exactly like the App's dev build: the record is how agents
     decide a surface is alive, and a test window (usually watching a throwaway AIOS_BUS_DIR) would
     tell them Glass is serving the real inbox when it is not. Measured in the 0.5.13 round: an
     Extension Development Host overwrote ~/.aios/surfaces/glass.json with its own pid. */
  if (devHost) log('spawn-inbox: presence not announced — dev host (a dev instance must not overwrite the real record)');
  else try {
    const sdir = path.join(os.homedir(), '.aios', 'surfaces');
    fs.mkdirSync(sdir, { recursive: true });
    const version = context.extension?.packageJSON?.version ?? '?';
    /* The literal, not MY_SURFACE: that const is declared further down this function, and hoisting
       it would move a value the whole bus keys on for the sake of a log line. `parsePresence`
       validates the string against the shared Surface type, so a typo here fails loudly rather
       than writing a presence record nobody can match. */
    const mySurface: Surface = 'glass';
    /* The tree ROOT, not process.pid. Measured 2026-08-14: this extension host was pid 53705 (a
       "Helper (Plugin)" process) while a terminal it owns descended from 92733 (the ptyHost
       "Helper") — SIBLINGS, both children of the IDE's Electron root 92519. Announcing the
       extension host made every IDE-hosted session derive "neither", which is precisely the
       question this record exists to answer. The root is the one pid that is an ancestor of both
       the announcing code and every terminal in this surface. */
    const ppidOf = (pid: number): number => {
      try {
        const out = execFileSync('ps', ['-o', 'ppid=', '-p', String(pid)], { encoding: 'utf8' }).trim();
        const n = Number(out);
        return Number.isFinite(n) ? n : 0;
      } catch { return 0; }
    };
    const root = processTreeRoot(process.pid, ppidOf);
    const pfile = path.join(sdir, `${mySurface}.json`);
    const readRec = (): string | undefined => {
      try { return fs.readFileSync(pfile, 'utf8'); } catch { return undefined; }
    };
    /* Signal 0 checks existence + permission and delivers nothing. Only ESRCH proves absence —
       EPERM means the process is there and simply not ours to signal, which is still alive. */
    const pidAlive = (pid: number): boolean => {
      if (!Number.isInteger(pid) || pid <= 1) return false;
      try { process.kill(pid, 0); return true; } catch (err) {
        return (err as NodeJS.ErrnoException)?.code !== 'ESRCH';
      }
    };
    const claim = (why: string): void => {
      const rec = parsePresenceRecord(readRec());
      if (presenceVerdict(rec, root, pidAlive) === 'leave') {
        if (why === 'announce') log(`spawn-inbox: presence left to pid ${rec?.pid} — it is still running`);
        return;
      }
      fs.mkdirSync(sdir, { recursive: true });
      fs.writeFileSync(pfile,
        JSON.stringify({ surface: mySurface, pid: root, at: Date.now(), version }, null, 2) + '\n', 'utf8');
      log(`spawn-inbox: ${why} presence — ${mySurface} root pid ${root} (extension host ${process.pid})`);
    };
    claim('announce');
    /* THE BACKSTOP, and the part no announce/retract pairing can replace: re-claim whenever the
       record names nobody alive. That covers the window we deferred to having since closed, and
       it covers every crash — where `dispose` never runs and a dead pid would otherwise sit in
       the file indefinitely. Passive while the record is healthy, so two live windows settle
       rather than trade it every tick. */
    const heal = setInterval(() => { try { claim('re-claimed'); } catch { /* next tick */ } }, 20_000);
    context.subscriptions.push({ dispose: () => clearInterval(heal) });
    /* Withdraw it on a clean deactivate — and ONLY if the record is still ours.
       Two surfaces share this directory, so a departing Glass must not delete the App's file.
       This check alone was once believed to cover a second window re-announcing over ours; it
       does not, and could not — announce is what assigns ownership, so the second window OWNED
       the record and deleted it on the way out. The claim-if-vacant above is the other half.
       A disposable rather than work inside deactivate(): the extension host disposes
       subscriptions on unload, on window reload and on extension update — deactivate() alone
       misses cases and would have to re-derive the root pid it no longer has in scope. */
    context.subscriptions.push({
      dispose: () => {
        try {
          if (!mayRetract(parsePresenceRecord(readRec()), root)) return;   // not ours — leave it
          fs.unlinkSync(pfile);
        } catch { /* absent, unreadable, or already gone — all fine */ }
      },
    });
  } catch (e) {
    log(`spawn-inbox: presence not announced (${e instanceof Error ? e.message : String(e)})`);
  }
  // The inbox documents ITSELF, at the point of need. Sessions kept reverse-engineering the
  // schema out of this source file (and mis-addressing each other via pgrep / terminal tab
  // names, which lie for a RESUMED session), so the directory now ships its own README —
  // written by the component that implements the handler, refreshed on every activation, so
  // the doc can never drift from the dispatch below. Not a *.json file → the watcher ignores it.
  try {
    /* Claude Code's folder as it is on THIS machine: CLAUDE_CONFIG_DIR moves the registry and the
       transcripts, and an agent following ~/.claude would read the wrong ones (aios-glass#62). */
    const cc = claudeDirForDocs();
    /* #266: the shared text (@the-aios/surface-core/inboxReadme), the same body the App writes, with
       this machine's Claude Code folder in its paths. Which surface writes is decided by the shared
       rule too: by contract and text revision, so the two never trade the file. */
    const version = String(context.extension?.packageJSON?.version ?? '?');
    const readme = buildInboxReadme({ surface: 'glass', version, claudeDir: cc });
    const readmePath = path.join(spawnInboxDir, 'README.md');
    let existing: string | undefined;
    try { existing = fs.readFileSync(readmePath, 'utf8'); } catch { /* first run */ }
    if (shouldWriteReadme(existing, readme, { surface: 'glass', version, claudeDir: cc })) { fs.writeFileSync(readmePath, readme, 'utf8'); }
  } catch { /* non-fatal — the bus works without its docs */ }
  // ── `send` delivery, made honest (2026-07-25) ──────────────────────────────
  // Observed in the wild: a `send` into a session that was BUSY vanished completely —
  // the text never reached the TUI's input and was never queued, so the request looked
  // delivered (the request file is consumed on pickup) while the target never saw it.
  // Consuming the file proves only that Glass picked it up. So delivery now: waits for
  // the target to be idle, delivers, then VERIFIES the text became a turn in that
  // session's own transcript — and says so loudly when it can't. Never report a success
  // we haven't observed.
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  const transcriptFor = (sessionId: string): string | undefined => {
    const projects = path.join(claudeConfigDir(), 'projects');
    try {
      for (const d of fs.readdirSync(projects)) {
        const p = path.join(projects, d, `${sessionId}.jsonl`);
        if (fs.existsSync(p)) { return p; }
      }
    } catch { /* no projects dir — unverifiable, not fatal */ }
    return undefined;
  };
  // A needle that survives JSON encoding: the first long run of characters that are not
  // escaped inside a .jsonl (no quotes/backslashes), so a match isn't lost to escaping.
  const safeNeedle = (text: string): string => {
    const m = text.match(/[A-Za-z0-9 ,.\-—:;()!?']{24,}/);
    return (m ? m[0] : text.slice(0, 24)).slice(0, 48);
  };
  /** Deliver a bus `send`. Returns true ONLY when the text was seen to become a turn in
   *  the target's own transcript — the caller keeps the request file unless that holds. */
  /* 'release' is DISTINCT from 'undeliverable'. Collapsing them is the bug this fixes: a
     handoff budget running out means "no sibling left to try", never "this message cannot be
     delivered". See decideAfterVerifyMiss in core/sendQueue. */
  /* 'unverified': typed once, but the target's transcript could not be read — finished,
     never re-typed. 'gone': the request file vanished before a type, so nothing is typed. */
  type SendOutcome = 'verified' | 'unverified' | 'no-terminal' | 'release' | 'undeliverable' | 'superseded' | 'gone';
  /** Every send currently held by any surface, as the queue sees it (both surfaces'
   *  `.holding` files: claim time orders them, `from` decides supersession). */
  const heldSends = (): QueuedSend[] => {
    const out: QueuedSend[] = [];
    let names: string[] = [];
    try { names = fs.readdirSync(spawnInboxDir).filter((n) => n.endsWith('.json.holding')); } catch { return out; }
    for (const n of names) {
      try {
        const b = JSON.parse(fs.readFileSync(path.join(spawnInboxDir, n), 'utf8')) as Record<string, unknown>;
        if (!isQueuedDelivery(normalizeVerbQ(b.action), b) || typeof b.name !== 'string') continue;   // sends + resume-to-live (should-fix 11)
        const claim = parseClaimQ(b._claim);
        /* A hold whose holder is DEAD is not in line (review should-fix 8): it would block its
           target until someone adopts it. The periodic sweep below adopts and delivers it. */
        if (claim && !pidAlive(claim.pid)) continue;
        out.push({
          key: n, target: sessionKey(b.name), from: cleanFrom(b.from), queuedAt: queuedAtOf(b, claim ? claim.at : fs.statSync(path.join(spawnInboxDir, n)).mtimeMs),
          /* #266: only a send naming the file it replaces retires it (the shared queue checks the sender). */
          replaces: normalizeVerbQ(b.action) === 'send' && typeof b.replaces === 'string' ? b.replaces : undefined,
          batchable: normalizeVerbQ(b.action) === 'send' && typeof b.prompt === 'string' && !!b.prompt && !/^\s*\//.test(b.prompt),
          bytes: typeof b.prompt === 'string' ? Buffer.byteLength(b.prompt, 'utf8') : 0,
        });
      } catch { /* mid-write or gone */ }
    }
    return out;
  };
  /* The REASON travels with the outcome. It used to be discarded and the caller wrote a
     generic "delivery not verified" into every dead letter — so a send to a session that never
     existed (nothing sent, nothing to verify) read identically to one that was typed and lost.
     A dead letter is read by a human hours later and its reason IS the payload; a reason that
     describes the wrong failure sends them hunting for a delivery that never happened. */
  /** The plugins whose commands the bus passes on (core/busText), read when one is met. From the folder the operator's own
   *  settings name, never the open workspace that frameworkRoot() falls back to. */
  const busPlugins = (): string[] => aiosPlugins(frameworkPathAsWritten());
  type SendNote = { lastSendReason: string; supersededBy: string };   // one per request: two sends can end in the same moment, and each names its own reason and the message that replaced it
  /* `releases` was a parameter here purely to feed decideAfterVerifyMiss. That branch is gone
     (an already-typed message must never be handed on), so the parameter is gone too — a
     parameter nothing reads is a claim that something does. The sibling handoff still exists,
     bounded by `_releases` on the request file, on the 'no-terminal' path. */
  const deliverSend = async (name: string, prompt: string, sendFrom: string | undefined, heldPath: string, note: SendNote): Promise<SendOutcome> => {
    const find = async () => (await listRunningAgents()).find((a) => a.name === name);
    /* Two live sessions with this exact name: neither is "the" target, so nothing is typed and the registry settles
       nothing (the App's stop, in the same words: @the-aios/surface-core/nameResolve). */
    const sameName = async () => (await listRunningAgents()).filter((a) => a.name === name);
    const theOne = async () => { const hits = await sameName(); return hits.length === 1 ? hits[0] : undefined; };
    const started = Date.now();
    let attempts = 0;   // how many times we have actually TYPED into the target
    /* SPILL HERE, before anything computes a needle. The spill first lived in sendToSession —
       downstream of this function's verification marker — so Glass verified against the LONG
       prompt while typing a POINTER. The marker could never appear, every cycle scored a miss,
       and the message was re-delivered until the attempt cap stopped it: three copies into one
       session, then a successful delivery reported as undelivered when the hold expired.
       Caught in a dev host; unit tests and smoke were green for all of it.
       Everything below must reason about the text that is actually sent. */
    /* What the bus may put into a session (core/busText): anything else is refused before it waits its turn. A long or
       multi-line one is typed as a line naming its file, and the text as typed is checked once more below. */
    const refusal = typedTextRefusal(prompt, needsPointer(prompt) ? '' : prompt, busPlugins);
    if (refusal) {
      note.lastSendReason = `send to '${name}' refused: ${refusal}`;
      log(`spawn-inbox: ${note.lastSendReason}`);
      return 'undeliverable';
    }
    const deliverText = spillIfLong(name, prompt);
    if (deliverText.failed) {
      void vscode.window.showWarningMessage(`AIOS Glass: refusing to send ${byteLength(prompt)} bytes to “${name}” — over the inline limit and the payload file could not be written. Nothing was delivered.`);
      return 'undeliverable';
    }
    /* The text is fixed at the FIRST type, not here — a message that queued gets its age
       stamped on, and everything downstream (needle, baseline, provenance) must see that text. */
    let text = deliverText.text;
    let firstTypedAt = 0;
    let stampDropLogged = false;   // said once per send, not on every pass of a hold
    let batchTaken = false; let batchText_ = '';   // #266: the batch is taken once, before the first type
    let replaceRefusalLogged = false;   // #266: said once per send
    const MAX_HOLD_MS = TIMINGS.MAX_HOLD_MS;   // protocol value — verification budget AFTER the first type
    const myKey = heldPath ? path.basename(heldPath) : '';
    let typed: { text: string; at: number } | undefined;   // what this send last typed, and when
    let holdSince: number | undefined; let holdSaid = '';
    const gate = async (term: vscode.Terminal): Promise<'type' | 'enter' | 'hold'> => {
      const look = await lookAtBox(term);
      const g = sendGate({ look, typed, present: vscode.window.state.focused && vscode.window.activeTerminal === term, holdSince, now: Date.now() });
      holdSince = g.holdSince;
      const why = g.do !== 'hold' ? '' : g.why === 'box' ? 'its input box holds text that was not sent; the message waits until the box is empty (up to 24 h)' : 'you are at its terminal; the message waits up to 3 min';
      if (why && why !== holdSaid) log(`spawn-inbox: send → '${name}' waits: ${why}`);
      if (why) holdSaid = why;
      return g.do;
    };
    const gaveUp = (): boolean => {
      const waited = Date.now() - (firstTypedAt || myQueuedAt);
      if (waited < (firstTypedAt ? TIMINGS.MAX_HOLD_MS : TIMINGS.QUEUE_CEILING_MS)) return false;
      note.lastSendReason = `the input box of '${name}' still held text that was not sent when this message's waiting time ran out (${Math.round(waited / 60000)} min), so it was not typed${firstTypedAt ? ' again' : ''}`;
      log(`spawn-inbox: send → '${name}' NOT DELIVERED — ${note.lastSendReason}`);
      return true;
    };
    /* After a first type: has it arrived meanwhile? Asked before every wait and before every re-type, so a message that landed
       late ends as delivered, whatever the box holds by then. */
    let arrived: () => SendOutcome | undefined = () => undefined;
    let myQueuedAt = started;
    let myReplaces: string | undefined; let myBatchable = false;   // #266, read from the request itself
    try {
      if (heldPath) {
        const b = JSON.parse(fs.readFileSync(heldPath, 'utf8')); const c = parseClaimQ(b._claim); myQueuedAt = queuedAtOf(b, c ? c.at : started);
        const isSend = normalizeVerbQ(b.action) === 'send';
        myReplaces = isSend && typeof b.replaces === 'string' && /^[^/\\]{1,200}\.json$/.test(b.replaces) ? b.replaces : undefined;
        myBatchable = isSend && !/^\s*\//.test(prompt);
      }
    } catch { /* keep started */ }
    const me = (): QueuedSend => ({ key: myKey, target: sessionKey(name), from: sendFrom, queuedAt: myQueuedAt, replaces: myReplaces, batchable: myBatchable, bytes: Buffer.byteLength(prompt, 'utf8') });
    let announced = false;
    /* THE BASELINE IS CAPTURED ONCE, OUTSIDE THIS LOOP — ported from the App 2026-08-14.
       It used to be re-read at the top of every iteration, which made it useless for the one
       job it has: if attempt 1 landed late, iteration 2 re-read a baseline that ALREADY
       included that arrival, so `now - before` was 0 and the verdict stayed 'pending' forever.
       The message was then re-typed each cycle for the whole hold budget. That is the other
       half of the 2026-08-12 four-deliveries bug and the half that made it unrecoverable —
       after the text had landed, no later poll could ever prove it.
       A baseline that moves cannot detect the thing it is a baseline for. */
    let baseline: number | undefined;
    /* Count deliveries in what was appended since this send began — never the whole file. */
    const since = new TranscriptSince();
    const count = (sid: string, needle: string): number | null => {
      const appended = since.read(transcriptFor(sid), sid);   // looked up each time: a new session's transcript appears with its first prompt (#107)
      return appended === null ? null : countDeliveries(appended, text, needle, started);
    };
    /* A transcript we cannot read cannot verify anything, and re-typing on that is how one message
       arrived three times (measured on the App). Typed once → done, said plainly. */
    const finishUnverifiable = (): SendOutcome => {
      log(`spawn-inbox: send → '${name}' typed once; its transcript could not be read, so it is not verified and will not be re-typed`);
      return 'unverified';
    };
    /* #288: a `/remote-control` send is settled by the target's registry entry (core/remoteControl). Before it is typed, a
       target that has Remote Control again needs nothing, and typing it would open the panel: the request is done, untyped,
       with no dead letter. After it is typed, Remote Control attached is the proof of delivery, because Claude Code 2.1.347
       and later writes no transcript record for the command. Checked on every pass, so a held request ends as soon as the
       registry answers. */
    const isRc = isRemoteControlSend(prompt);
    const settledByRegistry = (a: { remoteControl?: true } | undefined): SendOutcome | undefined => {
      const settle = remoteControlSettle(prompt, !!firstTypedAt, a ? a.remoteControl === true : undefined);
      if (settle === 'none') return undefined;
      if (heldPath && !fs.existsSync(heldPath)) return 'gone';   // no longer ours to end
      log(settle === 'delivered'
        ? `spawn-inbox: send → '${name}' delivered + VERIFIED in the registry (Remote Control is attached) ✓`
        : `spawn-inbox: send → '${name}' done without typing: Remote Control is already attached (registry), and typing ${prompt.trim().split(/\s/)[0]} would open its panel`);
      return 'verified';
    };
    for (;;) {
      const named = await sameName();
      if (named.length > 1) {
        const names = named.map((a) => a.name);
        note.lastSendReason = firstTypedAt ? ambiguousAfterTypedReason(name, names) : ambiguousReason(name, names);
        log(`spawn-inbox: send → '${name}' NOT DELIVERED — ${note.lastSendReason}`);
        return 'undeliverable';
      }
      if (isRc) { const settled = settledByRegistry(await theOne()); if (settled) return settled; }
      /* A live but busy target is waited on until its next idle (QUEUE_CEILING_MS), not
         30 min; the never-type-into-busy rule is unchanged. */
      const decision = decideSend(await find(), Date.now() - myQueuedAt, TIMINGS.QUEUE_CEILING_MS);   // the ceiling runs from the FIRST queue time
      if (decision.do === 'undeliverable') {
        note.lastSendReason = decision.reason;
        log(`spawn-inbox: send → '${name}' NOT DELIVERED — ${decision.reason}`);
        void vscode.window.showWarningMessage(`AIOS Glass: message to “${name}” not delivered — ${decision.reason}. The request is kept on disk as .undelivered.`);
        return 'undeliverable';
      }
      if (decision.do === 'hold') {
        if (!announced) {
          announced = true;
          log(`spawn-inbox: ${decision.reason} — holding the message on disk until it goes idle (delivering into a busy session would drop it)`);
        }
        await sleep(2000);
        continue;
      }
      /* One at a time, oldest first, and a newer message from the same sender replaces
         an older one still waiting. Only before the first type: once typed, it is in flight. */
      if (!firstTypedAt && myKey) {
        const turn = queueTurn(me(), heldSends());
        if (turn.do === 'superseded') {
          note.supersededBy = turn.by;
          log(`spawn-inbox: send → '${name}' SUPERSEDED by a newer message from '${sendFrom}' (${turn.by}) — not delivering the older one`);
          return 'superseded';
        }
        if (turn.do === 'wait') {
          if (!announced) { announced = true; log(`spawn-inbox: send → '${name}' queued behind ${turn.behind}`); }
          await sleep(2000);
          continue;
        }
        /* Going out: retire every older message this one replaces NOW, rather than trusting each of
           them to notice later (0.11.0 test 6.4 — the older one checked after this was delivered and
           removed, found nothing newer, and went out too). */
        const replaced = supersedes(me(), heldSends());
        for (const old of replaced) {
          archiveSuperseded(path.join(spawnInboxDir, old.key), myKey);
          log(`spawn-inbox: retired ${old.key} — superseded by ${myKey}`);
        }
        /* #266: a replace that names nothing it may replace (missing, another sender's, another target) replaces nothing. */
        if (myReplaces && !replaced.length && !replaceRefusalLogged) { replaceRefusalLogged = true; log(`spawn-inbox: send → '${name}' names '${myReplaces}' to replace, but no held send to '${name}' from '${sendFrom ?? '?'}' has that name: nothing is replaced, and this one is delivered as written`); }
      }
      /* A hold that vanished before its first type was retired by a newer message (above, on either
         surface) — it must not be delivered. */
      if (myKey && !firstTypedAt && heldPath && !fs.existsSync(heldPath)) return 'superseded';
      const landed = arrived();
      if (landed) return landed;
      // deliver — but if the target's terminal isn't in THIS window, a sibling window may
      // hold it: report that distinctly so the caller can hand the request back instead of
      // condemning a message another window could have delivered.
      const term = await findAgentTerminal(name, decision.pid, 'locate');   // types nothing: the cached table (sendToSession reads fresh)
      if (!term) {
        log(`spawn-inbox: '${name}' is live but its terminal isn't in this window`);
        return 'no-terminal';
      }
      /* aios-app#433: nothing is typed onto text that was not sent. Asked here, before a batch is taken, and again right before
         typing (sendToSession). The only end to the wait is the queue's own limit; after a first type, the verify budget. */
      if ((await gate(term)) === 'hold') { if (gaveUp()) return 'undeliverable'; await sleep(2000); continue; }
      // Take a BASELINE count of the transcript BEFORE delivering (none yet counts as empty). Presence is
      // not evidence: on a sibling handoff or an adopted hold the marker is already in the
      // transcript from the earlier attempt, and one delivery can produce several
      // substring hits (assistants quote it back). Only a NEW user turn proves this
      // attempt landed. (Both measured by the AIOS App, 2026-07-25.)
      const pre = await find();
      const sid = pre?.sessionId;
      if (!sid) {
        log(`spawn-inbox: send → '${name}' — its registry entry has no session id, so a delivery could not be verified: nothing typed`);
        return 'undeliverable';
      }
      if (!firstTypedAt) {
        /* #266, nothing lost: the newer messages from this sender still waiting go out WITH this one,
           as one prompt, oldest first, each with its own queue line. Each is first recorded in this
           request's own file (`_batch`), so a dead letter for it carries every part, then archived as
           `.batched`. A batch is spilled to a payload file like any long prompt. Taken once, here. */
        let batch: { key: string; prompt: string; from?: string; queuedAt: number }[] = [];
        if (!batchTaken && heldPath) {
          const heldNow = heldSends();
          const batchKeys = batchFor(me(), heldNow);
          /* A carried part that replaces a held send never runs its own turn: retire what it replaces here, first. */
          for (const r of batchRetires(heldNow.filter((h) => batchKeys.includes(h.key)), heldNow)) {
            archiveSuperseded(path.join(spawnInboxDir, r.old.key), r.by);
            log(`spawn-inbox: retired ${r.old.key} — superseded by ${r.by}, which rides with ${myKey}`);
          }
          batch = takeBatch(heldPath, batchKeys);
        }
        batchTaken = true;
        if (batch.length) {
          const now = Date.now();
          const combined = batchText([{ text: prompt, waitedMs: now - myQueuedAt, from: sendFrom },
            ...batch.map((b) => ({ text: b.prompt, waitedMs: now - b.queuedAt, from: b.from }))], batchMarker());
          /* Several parts hold line breaks: always one payload file, whole, and one pointer line typed. */
          if (batchDelivery(batch.length + 1, combined) !== 'payload') { note.lastSendReason = 'a merged message must go by payload file'; return 'undeliverable'; }
          const spilled = spillIfLong(name, combined);
          if (spilled.failed) { note.lastSendReason = `a batch of ${batch.length + 1} messages is ${byteLength(combined)} bytes and the payload file could not be written`; return 'undeliverable'; }
          batchText_ = spilled.text;
          log(`spawn-inbox: send → '${name}' carries ${batch.length} newer message(s) from '${sendFrom}' in one prompt: ${batch.map((b) => b.key).join(', ')}`);
        }
        if (batchText_) text = batchText_;
        else {
          /* The inline-or-pointer decision was made once (spillIfLong). A stamp that would push an
             inline message past the limit is left off (and said): sendToSession would otherwise
             re-spill it, typing a pointer while the needle looks for the long text. */
          const stamped = stampAge(deliverText.text, Date.now() - myQueuedAt, sendFrom);
          const over = needsPointer(stamped) && !needsPointer(deliverText.text);
          if (over && !stampDropLogged) { stampDropLogged = true; log(`spawn-inbox: send → '${name}' delivered without its queue-age stamp, which would take it past the inline limit`); }
          text = over ? deliverText.text : stamped;
        }
      }
      const needleFor = safeNeedle(text);
      /* `started`, not the per-attempt clock: a bound that moves with each retry would reset the
         count mid-flight, which is the same failure as a moving baseline. See countUserTurns-
         Containing for why an unbounded count made a slash-command send unverifiable. */
      if (baseline === undefined) baseline = count(sid, needleFor) ?? 0;
      const before = baseline;
      /* The cap must gate the SEND. A 'wait' verdict continues this loop, so enforcing the
         limit only in the after-a-miss decision left the message being re-typed every cycle
         for the whole hold budget — the cap existed and capped nothing. */
      if (attempts >= maxAttemptsFor(text)) {
        if (Date.now() - firstTypedAt >= MAX_HOLD_MS) {
          note.lastSendReason = `sent ${attempts}x over ${Math.round((Date.now() - firstTypedAt) / 60000)} min without it ever appearing in the target transcript`;
          log(`spawn-inbox: send → '${name}' ${note.lastSendReason} — giving up`);
          return 'undeliverable';
        }
        await sleep(2000);
        continue;   // keep watching for a late arrival; never type again
      }
      /* The text exactly as it will be typed: stamped, merged with others, or a line naming its file. */
      const refusedNow = typedTextRefusal(text, text, busPlugins);
      if (refusedNow) { note.lastSendReason = `send to '${name}' refused: ${refusedNow}`; log(`spawn-inbox: ${note.lastSendReason}`); return 'undeliverable'; }
      /* The wait above can be long: an earlier type may have arrived meanwhile, and is never typed twice. */
      const landedNow = arrived();
      if (landedNow) return landedNow;
      /* The request must still exist at the moment of typing. A hold deleted by hand (or
         retired by a newer message) between attempts was typed anyway — the "re-send from memory". */
      if (heldPath && !fs.existsSync(heldPath)) {
        log(`spawn-inbox: send → '${name}' — its request file is gone, not typing`);
        return 'gone';
      }
      recordTyped(text, name, 'send', sendFrom);   // before typing, so the label can never lose the race
      if ((await sendToSession(name, text, decision.pid, gate)) === 'held') { const late = arrived(); if (late) return late; if (gaveUp()) return 'undeliverable'; await sleep(2000); continue; }
      attempts++;
      if (!firstTypedAt) firstTypedAt = Date.now();
      typed = { text, at: Date.now() };
      const needle = safeNeedle(text);
      arrived = () => {
        const late = count(sid, needle);
        if (late === null) return finishUnverifiable();
        if (!landedBeforeRetype(true, before, late)) return undefined;
        log(`spawn-inbox: send → '${name}' delivered + VERIFIED (it had arrived late; not typed again) ✓`);
        return 'verified';
      };
      const deadline = Date.now() + 20000;
      while (Date.now() < deadline) {
        await sleep(1500);
        if (isRc) { const settled = settledByRegistry(await theOne()); if (settled) return settled; }   // #288
        const now = count(sid, needle);
        if (now === null) return finishUnverifiable();
        const verdict = verifyVerdict(before, now);
        if (verdict === 'duplicate') {
          // Never smooth this over: a double delivery is contract 2's worst outcome
          // because it produces WRONG output, not missing output.
          log(`spawn-inbox: send → '${name}' DUPLICATE DETECTED — the marker gained more than one user turn. Another fulfiller likely delivered the same request.`);
          void vscode.window.showWarningMessage(`AIOS Glass: “${name}” appears to have received this message MORE THAN ONCE — check for a second fulfiller holding the same request.`);
          return 'verified';   // it did land; the duplication is the thing to shout about
        }
        if (verdict === 'verified') {
          log(`spawn-inbox: send → '${name}' delivered + VERIFIED (a new user turn, baseline ${baseline}) ✓`);
          return 'verified';
        }
      }
      /* It did not land inside the verify window. That is NOT the same as undeliverable —
         this used to return 'undeliverable' here and the caller retired the request, killing a
         message ~20s after claiming it while the 30-minute hold sat almost entirely unused.
         The four-way decision is shared with the other fulfiller so both surfaces agree by
         construction; re-deriving it here by hand is how they diverged in the first place. */
      /* Re-read the target: its STATUS matters as much as its existence now. A session that went
         busy while we were verifying has not had the chance to surface the turn, and treating
         that as a failed delivery is what produced four deliveries of one request. */
      const after = await find();
      const verdict = decideAfterVerifyMiss({
        targetAlive: !!after,
        targetBusy: !!after && !isDeliverable(after.status),
        heldMs: Date.now() - firstTypedAt,   // verification budget runs from the first type
        attempts,
        maxAttempts: maxAttemptsFor(text),
      });
      log(`spawn-inbox: send → '${name}' not verified — ${verdict.do}: ${verdict.reason}`);
      /* No 'release' branch: decideAfterVerifyMiss can no longer return one, because reaching
         here means the text WAS typed and handing it to a sibling means typing it twice. Release
         lives only on the 'no-terminal' path above, where nothing was typed. */
      if (verdict.do === 'retry') continue;                       // deliver again
      if (verdict.do === 'wait') { await sleep(2000); continue; } // never type again; keep watching
      note.lastSendReason = verdict.reason;
      void vscode.window.showWarningMessage(`AIOS Glass: could not deliver the message to “${name}” — ${verdict.reason}. It is kept on disk as .undelivered.`);
      return 'undeliverable';
    }
  };

  // Claim a request by RENAMING it out of the watcher's `*.json` glob, rather than
  // deleting it on pickup. The rename is atomic, so a create+change event pair (or a
  // second IDE window) cannot double-handle the same request — and because the file
  // still exists, a message that has to wait for a busy target survives an IDE reload
  // instead of evaporating with the extension's memory. Deleted only once the work is
  // done (for `send`: once delivery is VERIFIED); abandoned as `.undelivered` otherwise.
  // ── contract 2: addressing, claim ownership, and sibling handoff ──────────────
  const MY_SURFACE = 'glass' as const;
  // These four are PROTOCOL, shared with every other fulfiller — see TIMINGS in
  // core/sendQueue.ts. Diverging on any of them reintroduces double delivery (the App
  // measured it: their 15-min staleness vs our 45 opened a 30-min window where both
  // sides' ownership beliefs were correct and both delivered).
  const TARGET_TTL_MS = TIMINGS.RETIRE_TTL_MS;
  const HOLD_STALE_MS = TIMINGS.HOLD_STALE_MS;
  const MAX_RELEASES = TIMINGS.MAX_RELEASES;

  const readJson = (p: string): Record<string, unknown> | undefined => {
    try { const v = JSON.parse(fs.readFileSync(p, 'utf8')); return v && typeof v === 'object' ? v as Record<string, unknown> : undefined; }
    catch { return undefined; }
  };
  const ageOf = (p: string): number => {
    try { return Math.max(0, Date.now() - fs.statSync(p).mtimeMs); } catch { return 0; }
  };
  const pidAlive = (pid: number): boolean => {
    try { process.kill(pid, 0); return true; } catch { return false; }
  };
  /** Write the claim INTO the held file, so the claim is self-describing: a recovering
   *  process (ours or the App's) can tell a live hold from an orphan, and any
   *  `.undelivered` artifact carries who held it and when. */
  const stampClaim = (held: string): void => {
    const body = readJson(held) ?? {};
    /* When it FIRST queued — set once, kept through adoption and release (a re-stamped
       claim time let a stale message overtake its own correction). An adopted hold's first
       queue time is its previous claim's, when it has no _queuedAt of its own. */
    const prev = parseClaimQ(body._claim);
    withQueuedAt(body, prev ? prev.at : Date.now());
    body._claim = { surface: MY_SURFACE, pid: process.pid, at: Date.now() };
    try { fs.writeFileSync(held, JSON.stringify(body, null, 2), 'utf8'); } catch { /* keep the claim anyway */ }
  };

  const claimRequest = (fsPath: string): string | undefined => {
    if (isHoldPath(fsPath)) { return fsPath; }        // recovering an orphan — already claimed
    const held = holdPathFor(fsPath);
    try { fs.renameSync(fsPath, held); } catch { return undefined; }
    stampClaim(held);
    return held;
  };
  /** Hand a request back so a SIBLING window can try it — very different from declaring
   *  it undeliverable. The claimer that can't see the target's terminal may simply be the
   *  wrong window. Bounded by `_releases` so two windows can't ping-pong forever. */
  /** Is the AIOS App's bus running right now? Its presence record names a pid; only a live pid counts
   *  (a record outlives its process). Used to hand it a request only it can fulfil. */
  const appSurfaceAlive = (): boolean => {
    const rec = parsePresenceRecord((() => {
      try { return fs.readFileSync(path.join(os.homedir(), '.aios', 'surfaces', 'app.json'), 'utf8'); } catch { return undefined; }
    })());
    const pid = Number(rec && rec.pid);
    if (!Number.isInteger(pid) || pid <= 1) return false;
    try { process.kill(pid, 0); return true; } catch (err) { return (err as NodeJS.ErrnoException)?.code !== 'ESRCH'; }
  };
  const releaseToSibling = (held: string): boolean => {
    const body = readJson(held) ?? {};
    /* Older Apps wrote `releases`; read both, the larger wins (the count only bounds a ping-pong). */
    const releases = Math.max(typeof body._releases === 'number' ? body._releases : 0, typeof body.releases === 'number' ? body.releases : 0);
    if (!shouldReleaseForSibling(releases, MAX_RELEASES)) { return false; }
    const marked = withTried(body, fulfillerId(MY_SURFACE, process.pid));   // so I never re-claim my own release
    marked._releases = releases + 1;
    delete marked._claim;
    const back = held.slice(0, -HOLD_SUFFIX.length);
    try {
      fs.writeFileSync(held, JSON.stringify(marked, null, 2), 'utf8');
      fs.renameSync(held, back);
      log(`spawn-inbox: released ${path.basename(back)} for another window to try (handoff ${releases + 1}/${MAX_RELEASES}; tried=[${triedBy(marked).join(',')}])`);
      /* NOTHING ROTS. My own watcher now skips this file (I am in `_tried`), and if no sibling is
         running there is nobody left to fire. So the releaser — already awake — owns the honest
         ending: re-check after the same grace an absent addressee gets, and dead-letter if it is
         still sitting there. Without this, `_tried` would trade a false dead letter for a silent
         one, which is a worse bargain. */
      setTimeout(() => { void consumeSpawnRequest(back); }, TARGET_TTL_MS);
      return true;
    } catch { return false; }
  };
  /* Review nit: a superseded message is ARCHIVED with what replaced it, never silently deleted —
     a deletion reads exactly like a delivery to the sender. Old records are pruned after a week. */
  /**
   * #266: take the batch `batchFor` chose. Each part is read, recorded in the carrying request's own
   * held file under `_batch` (so its dead letter, if it gets one, holds every part), and only then moved
   * to `_archive/<name>.json.batched`. A part that vanished or cannot be read is left out, never guessed.
   */
  const takeBatch = (held: string, keys: readonly string[]): { key: string; prompt: string; from?: string; queuedAt: number }[] => {
    if (!keys.length) return [];
    const parts: { key: string; prompt: string; from?: string; queuedAt: number; body: Record<string, unknown> }[] = [];
    for (const key of keys) {
      try {
        const body = JSON.parse(fs.readFileSync(path.join(spawnInboxDir, key), 'utf8')) as Record<string, unknown>;
        if (typeof body.prompt !== 'string' || !body.prompt) continue;
        parts.push({ key, prompt: body.prompt, from: cleanFrom(body.from), queuedAt: queuedAtOf(body, Date.now()), body });
      } catch { /* gone or mid-write: not taken */ }
    }
    if (!parts.length) return [];
    try {
      const mine = JSON.parse(fs.readFileSync(held, 'utf8')) as Record<string, unknown>;
      mine._batch = parts.map((p) => ({ key: p.key, from: p.from, prompt: p.prompt, _queuedAt: p.queuedAt }));
      fs.writeFileSync(held, JSON.stringify(mine, null, 2) + '\n');
    } catch { return []; }   // cannot record them: deliver this one alone, and the others keep their own turn
    const archive = path.join(spawnInboxDir, '_archive');
    try { fs.mkdirSync(archive, { recursive: true }); } catch { /* exists */ }
    const taken: { key: string; prompt: string; from?: string; queuedAt: number }[] = [];
    for (const p of parts) {
      try {
        fs.writeFileSync(path.join(archive, batchedName(p.key)), JSON.stringify(batchedBody(p.body, path.basename(held), MY_SURFACE, Date.now()), null, 2) + '\n', { mode: ARCHIVE_MODE });
        fs.unlinkSync(path.join(spawnInboxDir, p.key));
        taken.push({ key: p.key, prompt: p.prompt, from: p.from, queuedAt: p.queuedAt });
      } catch { /* still in the inbox: it keeps its own turn */ }
    }
    try {
      for (const n of fs.readdirSync(archive)) {
        if (!n.endsWith(BATCHED_SUFFIX)) continue;
        try { if (Date.now() - fs.statSync(path.join(archive, n)).mtimeMs > SUPERSEDED_KEEP_MS) fs.unlinkSync(path.join(archive, n)); } catch { /* gone */ }
      }
    } catch { /* no archive */ }
    return taken;
  };
  const archiveSuperseded = (held: string, by: string): void => {
    if (!fs.existsSync(held)) return;   // already retired by the message that replaced it
    try {
      const dir = path.join(spawnInboxDir, '_archive');
      fs.mkdirSync(dir, { recursive: true });
      const dest = path.join(dir, supersededName(path.basename(held)));
      fs.writeFileSync(dest, JSON.stringify(supersededBody(readJson(held) ?? {}, by, MY_SURFACE, Date.now(), writtenName(path.basename(held))), null, 2) + '\n', { mode: ARCHIVE_MODE });
      fs.unlinkSync(held);
      log(`spawn-inbox: archived ${path.basename(dest)} — superseded by ${by || 'a newer message'}`);
      for (const n of fs.readdirSync(dir)) {
        if (!n.endsWith(SUPERSEDED_SUFFIX)) continue;
        try { if (Date.now() - fs.statSync(path.join(dir, n)).mtimeMs > SUPERSEDED_KEEP_MS) fs.unlinkSync(path.join(dir, n)); } catch { /* gone */ }
      }
    } catch { try { fs.unlinkSync(held); } catch { /* already gone */ } }
  };
  const releaseRequest = (held: string, undelivered: boolean, why?: string): void => {
    try {
      if (undelivered) {
        const dead = undeliveredPathFor(held);
        // Put the reason IN the file too: the operator reads disk more often than an output
        // channel, and a bare artifact with no explanation is only half-honest.
        // (Convention adopted from the AIOS App.)
        const body = readJson(held) ?? {};
        body._undelivered = { reason: why ?? 'not delivered', at: Date.now(), surface: MY_SURFACE };
        try { fs.writeFileSync(held, JSON.stringify(body, null, 2), 'utf8'); } catch { /* keep going */ }
        fs.renameSync(held, dead);
        log(`spawn-inbox: left ${path.basename(dead)} on disk — ${why ?? 'not delivered'}`);
      } else {
        fs.unlinkSync(held);
      }
    } catch { /* already gone */ }
  };

  /* ── contract 5: `open` ──────────────────────────────────────────────────────────────────────
     The decision is the shared one (@the-aios/surface-core/openRequest, framework inbox-contract-5.md).
     THE ROOT is the framework root only, prepared once when the bus starts: the workspace-folder
     list lives in a file any session can write, so it does not count for a session's request; a
     root that does not look like a framework turns `open` off. What the operator gets is the App's
     rule (27/11): a read-only snapshot that never reloads, in a tab, with "Open to edit" in the
     title bar. Glass never moves the keyboard (preserveFocus) and never raises its window. */
  const firstSeen = new Map<string, { ino: number; at: number }>();
  const presentAtStart = new Set<string>();
  let draining = false;
  let decidedOpens: DecidedOpen[] = [];
  let openRoots: PreparedRoot[] = [];
  let openOff = '';
  const prepareOpenRoots = (): void => {
    /* The root as written (~/aios) beside the resolved one, so a path a session gives through ~/aios and the same path
       through the real folder both pass (0.6.0 hand test, G2; the App's fd9f136). openRootList adds the written one
       only when it resolves to frameworkRoot(): never a second root when that fell through to another folder (#88). */
    openRoots = prepareRoots(openRootList(frameworkRoot(), frameworkPathAsWritten()), os.homedir());
    /* prepareRoots already drops a root that does not hold vault/ and plugins/aios/. The root stays as
       prepared until the window reloads. */
    openOff = !openRoots.length ? 'there is no usable framework root (missing, the home folder, inside a hidden folder, or without vault/ and plugins/aios/); it is read when the window starts' : '';
    if (openOff) log(`spawn-inbox: open is OFF: ${openOff}`);
  };
  let floodDropped = 0;
  let floodLast: Record<string, unknown> | undefined;
  let floodTimer: NodeJS.Timeout | undefined;
  const flushFlood = (): void => {
    if (floodTimer) { clearTimeout(floodTimer); floodTimer = undefined; }
    const last = floodLast; const n = floodDropped;
    floodLast = undefined; floodDropped = 0;
    if (!last || !n) return;
    const reason = `open refused (flood): ${n} open request(s) dropped in the last minute; more than 20 a minute are not shown`;
    const dest = path.join(spawnInboxDir, `open-flood-${Date.now()}-${process.pid}.json.undelivered`);
    try {
      fs.writeFileSync(dest, JSON.stringify({ ...last, _undelivered: { reason, at: Date.now(), surface: MY_SURFACE } }, null, 2), 'utf8');
      log(`spawn-inbox: left ${path.basename(dest)} on disk — ${reason}`);
    } catch (e) { log(`spawn-inbox: flood notice NOT written (${e instanceof Error ? e.message : String(e)}) — ${reason}`); }
  };
  context.subscriptions.push({ dispose: flushFlood });   // written when the window closes, rather than lost
  const runOpen = async (held: string, body: Record<string, unknown>, seen: { seenAgoMs: number; atStart: boolean }): Promise<void> => {
    const now = Date.now();
    /* Open off: no roots, so the decision refuses at check 8, after the flood and rate counting. */
    const d = decideOpen({ body, seenAgoMs: seen.seenAgoMs, presentAtStart: seen.atStart, nowMs: now, roots: openRoots, decided: decidedOpens });
    if (d.do === 'open' || d.counted) decidedOpens = rememberDecided(decidedOpens, { name: d.do === 'open' ? d.name : (d.name ?? '?'), at: now }, now);
    if (d.do === 'refuse') {
      if (d.why === 'flood') {
        /* A flood: each extra request goes at once, with no dead letter of its own. A minute after the first
           drop (or when the window closes) ONE dead letter, under a name of its own (never a request's: a
           session may reuse its file name), counts them and carries the last one's fields. */
        floodDropped++;
        floodLast = { action: 'open', name: body.name, path: body.path };
        releaseRequest(held, false);
        if (!floodTimer) floodTimer = setTimeout(flushFlood, 60_000);
        return;
      }
      releaseRequest(held, true, d.why === 'unavailable' && openOff
        ? `open refused (unavailable): open is off in this window: ${openOff}` : `open refused (${d.why}): ${d.reason}`);
      return;
    }
    /* Glass has no viewer of its own for PDF: VS Code would hand it to whatever extension claims it,
       with that extension's rules for scripts and launch actions. */
    if (/\.pdf$/i.test(d.path)) { releaseRequest(held, true, 'open refused (unreadable): Glass has no viewer of its own for PDF documents'); return; }
    const asset = ASSET_EXT.test(d.path);
    const r = readChecked(d.path, d.identity, { roots: openRoots, asBytes: asset });
    if (!r.ok) { releaseRequest(held, true, `open refused (unavailable): ${r.reason}`); return; }
    const bytes = typeof r.content === 'string' ? Buffer.from(r.content, 'utf8') : r.content;
    const uri = snapshots.add({ real: d.path, bytes, by: d.name, identity: d.identity, asset });
    /* Never into the editor the operator is typing in: VS Code would reuse that widget, and the keys
       would land in the snapshot. Beside it, then. */
    /* From the active TAB, not the text editor: a webview, a terminal in the editor area or an image has
       no text editor, and opening into its group would hide what the operator is using. */
    const activeTab = vscode.window.tabGroups.activeTabGroup.activeTab;
    const viewColumn = activeTab && tabUri(activeTab)?.scheme !== SNAPSHOT_SCHEME ? vscode.ViewColumn.Beside : undefined;
    try {
      if (asset) {
        /* VS Code's own image preview (an <img> under a strict policy), never an editor another
           extension associates with the type. */
        await vscode.commands.executeCommand('vscode.openWith', uri, 'imagePreview.previewEditor', { preview: false, preserveFocus: true, viewColumn });
      } else {
        const doc = await vscode.workspace.openTextDocument(uri);
        const ed = await vscode.window.showTextDocument(doc, { preview: false, preserveFocus: true, viewColumn });
        if (d.line) {
          const ln = Math.min(Math.max(0, d.line - 1), Math.max(0, doc.lineCount - 1));
          const at = new vscode.Position(ln, 0);
          ed.selection = new vscode.Selection(at, at);
          ed.revealRange(new vscode.Range(at, at), vscode.TextEditorRevealType.InCenter);
        }
      }
      releaseRequest(held, false);
      log(`spawn-inbox: open ${path.basename(d.path)} for '${d.name}', read only`);
    } catch (e) {
      snapshots.drop(uri.path);
      releaseRequest(held, true, `open failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const consumeSpawnRequest = async (fsPath: string): Promise<void> => {
    const base = path.basename(fsPath);
    /* Contract 5: when THIS window first saw the request, by its own clock (never the file's), and
       whether it was already waiting when Glass started. Only `open` uses it. */
    let seen = { seenAgoMs: Infinity, atStart: true };   // an adopted hold: an `open` in it is late by definition
    if (!isHoldPath(fsPath)) {
      let ino = -1;
      try { ino = fs.statSync(fsPath).ino; } catch { /* gone: the claim will say so */ }
      const prior = firstSeen.get(fsPath);
      if (!prior || prior.ino !== ino) { firstSeen.set(fsPath, { ino, at: Date.now() }); presentAtStart.delete(fsPath); }   // a new request under an old name
      if (draining) presentAtStart.add(fsPath);
      seen = { seenAgoMs: Date.now() - (firstSeen.get(fsPath) as { at: number }).at, atStart: presentAtStart.has(fsPath) };
    }
    if (isHoldPath(fsPath)) {
      // Recovery: only adopt a hold whose claimer is gone, or that is stale. Adopting a
      // FRESH hold belonging to a live process (the App, or a sibling window) would
      // deliver the same message twice.
      const claim = parseClaim(readJson(fsPath)?._claim);
      if (!canAdoptHold(claim, Date.now(), HOLD_STALE_MS, claim ? pidAlive(claim.pid) : false)) {
        log(`spawn-inbox: ${base} is actively held by ${claim?.surface} (pid ${claim?.pid}) — leaving it alone`);
        return;
      }
      if (claim) { log(`spawn-inbox: adopting ${base} — ${pidAlive(claim.pid) ? 'hold went stale' : `holder (pid ${claim.pid}) is gone`}`); }
    } else {
      // Addressing: a request may name the surface that should fulfil it. Fulfilment is
      // targeted; RETIREMENT is shared, so a request addressed to a surface that never
      // runs can't rot silently.
      const fresh = readJson(fsPath) ?? {};
      const tried = triedBy(fresh);
      const myId = fulfillerId(MY_SURFACE, process.pid);
      const verdict = claimVerdict(fresh.surface, MY_SURFACE, ageOf(fsPath), TARGET_TTL_MS, tried, myId);
      if (verdict === 'skip') { firstSeen.delete(fsPath); presentAtStart.delete(fsPath); return; }   // addressed elsewhere, or already tried here
      if (verdict === 'retire') {
        /* Two ways here: addressed to an absent surface, or handed back by me and left untaken.
           Name the second one precisely — a sibling had its chance and did not take it. */
        const why = tried.includes(myId)
          ? `handed back for a sibling over ${Math.round(TARGET_TTL_MS / 60000)} min ago and no other surface took it`
          : unclaimedReason(String(fresh.surface), ageOf(fsPath), addresseeRunning(String(fresh.surface), pidAlive));
        const h = claimRequest(fsPath);
        if (h) { releaseRequest(h, true, why); }
        firstSeen.delete(fsPath); presentAtStart.delete(fsPath);
        return;
      }
    }
    const held = claimRequest(fsPath);
    firstSeen.delete(fsPath); presentAtStart.delete(fsPath);
    if (!held) { return; }                            // another handler/window claimed it
    let raw: string;
    try { raw = fs.readFileSync(held, 'utf8'); } catch { return; }
    if (!raw.trim()) { releaseRequest(held, false); return; }
    let req: { action?: unknown; name?: unknown; task?: unknown; model?: unknown; tier?: unknown; prompt?: unknown; fallback?: unknown };
    try { req = JSON.parse(raw); } catch {
      releaseRequest(held, true, 'malformed JSON'); return;
    }
    let name = String(req.name ?? '').trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
    /* Command bus verbs. An ABSENT action means spawn (back-compat with plain {name,task});
       a WRITTEN one must be a verb we implement.
         spawn  → launch a worker          · kill   → tear one down
         send   → prompt a LIVE session    · resume → reopen a CLOSED one, same someone
       An unrecognised verb is REFUSED rather than degraded to spawn: since resume arrived, the
       two outcomes differ (a fresh something vs the same someone), so guessing spawn for a
       typo'd `"resmue"` performs exactly the substitution resume exists to prevent. */
    const written = (typeof req.action === 'string' ? req.action : '').trim().toLowerCase();
    const action = normalizeVerb(req.action);
    /* Contract 5: `name` is who ASKS, and the shared decision checks it (with everything else). */
    if (action === 'open') { await runOpen(held, req as Record<string, unknown>, seen); return; }
    if (!name) { releaseRequest(held, true, "missing 'name'"); return; }
    /* A request addressing a LIVE session reaches it by its real registry name (bus/busTarget). */
    if (action === 'send' || action === 'kill' || action === 'resume') {
      const addressed = name;
      name = busTargetName(action, name, await listRunningAgents());
      if (action === 'kill' && sessionKey(name) !== sessionKey(addressed)) log(`spawn-inbox: kill '${addressed}' → renamed '${name}'`);
    }
    if (action === 'unknown') {
      releaseRequest(held, true,
        `unknown action '${written}' — this surface implements spawn, kill, send, resume and open. `
        + 'Omit "action" entirely for a plain spawn.');
      return;
    }
    /* Contract 4. The shared core decides (same function and conformance fixture as the
       App). A field that cannot be honoured is dead-lettered naming it, never silently dropped. */
    const c4 = contract4Fields(req as Record<string, unknown>, action);
    if (!c4.accept) {
      releaseRequest(held, true, `${c4.field} '${c4.value}' is not valid — ${c4.field === 'effort' ? 'use one of low, medium, high, xhigh, max' : 'use a rung or a model id'}`);
      return;
    }
    /* The worker's model (aios-app#230), decided before anything launches. `model` and `tier` say
       what a NEW session runs on, so they are read where one can start: a spawn, and a resume that
       asked for "fallback":"spawn". A plain resume starts nothing new, so the fields mean nothing
       to it and are no reason to refuse it. A value that cannot be used is dead-lettered naming
       the field; a rung is resolved by the framework's resolve-tier, lazily, only on the path
       that launches. */
    const wantsModel = action === 'spawn' || (action === 'resume' && req.fallback === 'spawn');
    const mf = wantsModel ? modelField(req.model) : {};
    const tf = wantsModel ? tierField(req.tier) : {};
    const badField = mf.fieldError ?? tf.fieldError;
    if (badField) { releaseRequest(held, true, badField.reason); return; }
    /** An explicit model wins over the tier, as in the wrapper. Neither written = nothing asked for:
     *  launchSpawn then starts the operator's saved model, as the App does. `false` = refused, already dead-lettered. */
    const workerModel = (): WorkerModel | false => {
      if (!tf.tier) return { model: mf.model };
      /* A written tier is always put to the script, even beside a model that wins over it: the
         wrapper refuses an unknown --tier before it looks at --model, and a rung nobody checked is
         a rung dropped in silence. */
      const r = resolveTier(tf.tier);
      if ('error' in r) { releaseRequest(held, true, r.error); return false; }
      if (mf.model) return { model: mf.model };
      log(`spawn-inbox: '${name}' tier ${tf.tier} → ${r.model ?? "the wrapper's pinned model"}`);
      return r;
    };
    /* A field only the App implements (cwd, App PR #77) is refused, never ignored: ignoring it
       opened the session in the framework root — silently the wrong folder. */
    const unsupported = unsupportedFieldReason(req as Record<string, unknown>, action);
    /* Review, 0.5.14: the refusal is about LAUNCHING. A resume whose session is already running
       launches nothing, so it is delivered like the App does (the folders are logged as not
       applied, further down). And a launch only the App can do is handed to the App when it is
       alive, instead of dead-lettering work that the surface beside us would have done. */
    const liveResume = !!unsupported && action === 'resume' && (await listRunningAgents()).some((a) => a.name === name);
    if (unsupported && !liveResume) {
      if (typeof (req as Record<string, unknown>).surface !== 'string' && appSurfaceAlive() && releaseToSibling(held)) { return; }
      releaseRequest(held, true, unsupported);
      return;
    }
    /* `group` (App 0.15.0): advisory, never refused. Glass has no tab groups, so a request naming one goes to the App
       when the App is alive (it puts the tab in the group); otherwise Glass starts it and says the group was not applied. */
    const group = appPreferredGroup(req as Record<string, unknown>, action);
    if (group && typeof (req as Record<string, unknown>).surface !== 'string' && appSurfaceAlive() && releaseToSibling(held)) { return; }
    if (group) log(`spawn-inbox: ${action} '${name}' — group '${group}' NOT applied: this surface has no tab groups`);
    const from = c4.from;
    /* Contract 4 on a spawn goes through the wrapper's --effort (canonical v0.8.9), as in the App. `advisor` is still accepted
       and has no effect: Claude Code retires it (aios-glass#96). */
    const c4Launch = { effort: c4.effort };
    if (c4.advisorIgnored) log(`spawn-inbox: ${action} '${name}': its "advisor" field has no effect`);
    try {
      if (action === 'kill') {
        // disposeAgentTerminal = the NON-interactive "kill now": dispose the worker's terminal
        // (closes the tab, SIGHUPs shell+claude+respawn loop); spawn-kill only for a LIVE session
        // that isn't in a terminal of this window; for one that already ended, the tab it left. NOT killGuardedDispose — that always pops
        // the capture/kill/cancel QuickPick for a human, which would hang a bus request.
        const outcome = await disposeAgentTerminal(name);
        const report = killReport(name, outcome);
        log(`spawn-inbox: ${report}`);
        // A terminal left open because its shell is busy is a kill that did not happen: say so on disk.
        if (killLeftOpen(outcome)) releaseRequest(held, true, report); else releaseRequest(held, false);
      } else if (action === 'send') {
        const prompt = typeof req.prompt === 'string' ? req.prompt : (typeof req.task === 'string' ? req.task : '');
        if (!prompt) { releaseRequest(held, true, "missing 'prompt'"); return; }
        // The request file stays on disk for the whole wait, and is removed ONLY when the
        // text is verified as a turn in the target's transcript. Anything else leaves a
        // `.undelivered` file — a message is never silently gone.
        // `_releases` is bookkeeping the fulfiller writes, not part of the public request
        // shape — read it off the raw body rather than widening the request type.
        const raw = ((): number => {
          try { const b2 = JSON.parse(fs.readFileSync(held, 'utf8')); return typeof b2._releases === 'number' ? b2._releases : 0; }
          catch { return 0; }
        })();
        const spent = raw;
        const note: SendNote = { lastSendReason: '', supersededBy: '' };
        const outcome = await deliverSend(name, prompt, from, held, note);
        if (outcome === 'verified' || outcome === 'unverified') { releaseRequest(held, false); }
        else if (outcome === 'superseded') { archiveSuperseded(held, note.supersededBy); }
        else if (outcome === 'gone') { /* removed by hand or retired elsewhere — nothing to finish */ }
        else if ((outcome === 'no-terminal' || outcome === 'release') && releaseToSibling(held)) { /* handed back; another window may take it */ }
        else {
          releaseRequest(held, true, outcome === 'no-terminal'
            ? "the target's terminal isn't in any window that tried — paste it manually"
            : (note.lastSendReason || 'delivery not verified — re-drop it or paste it manually'));
        }
      } else if (action === 'resume') {
        const prompt = typeof req.prompt === 'string' ? req.prompt : (typeof req.task === 'string' ? req.task : '');
        /* ALREADY AWAKE → reveal and deliver, never reopen. The caller asked for a specific
           someone; that someone is running, so resuming would create a SECOND process for one
           identity — the duplication this verb exists to avoid, reached from the other side. */
        const live = (await listRunningAgents()).find((a) => a.name === name);
        if (live) {
          await revealAgentTerminal(name, live.pid);
          log(`spawn-inbox: resume '${name}' — already running, revealing and delivering${c4.effort ? ' (effort NOT applied: a running session cannot change it)' : ''}${unsupported ? ' (cwd/addDirs NOT applied: a running session cannot change them)' : ''}`);
          if (!prompt) { releaseRequest(held, false); return; }
          /* Through the queue, like a send (review should-fix 11): passing the held file is what
             makes it wait its turn, be superseded by a newer correction, and carry its age. */
          const note: SendNote = { lastSendReason: '', supersededBy: '' };
          const outcome = await deliverSend(name, prompt, from, held, note);
          if (outcome === 'verified' || outcome === 'unverified') { releaseRequest(held, false); }
          else if (outcome === 'superseded') { archiveSuperseded(held, note.supersededBy); }
          else if (outcome === 'gone') { /* removed by hand or retired elsewhere — nothing to finish */ }
          else if ((outcome === 'no-terminal' || outcome === 'release') && releaseToSibling(held)) { /* handed back */ }
          else { releaseRequest(held, true, note.lastSendReason || 'delivery not verified — re-drop it or paste it manually'); }
          return;
        }
        const sid = await resumeIdFor(name, process.env.CLAUDE_CODE_SESSION_ID);
        const renamedTo = sid ? currentNameIfStale(sid, name) : '';
        if (renamedTo) {
          releaseRequest(held, true, `resume '${name}': that session is now called '${renamedTo}', so resume it as '${renamedTo}'. `
            + 'It was not reopened under the old name: its terminal and its tab would carry different names, and bus messages to either would be lost.');
          return;
        }
        /* A resume's prompt is a message too, and so is the task of the spawn it may fall back to (core/busText). */
        const refusal = firstPromptRefusal(prompt, busPlugins);
        if (refusal) { releaseRequest(held, true, `resume '${name}' refused, no session was started: ${refusal}`); return; }
        if (sid) {
          await launchResumeSession(name, sid, prompt, true, contract4LaunchArgs({ effort: c4.effort }), from);
          releaseRequest(held, false);
          return;
        }
        /* NO TRANSCRIPT. Falling back to a spawn unasked would hand back a fresh something for a
           request that named a someone — so refuse by default and SAY the name that could not be
           found, which is what makes the dead letter actionable. */
        if (req.fallback !== 'spawn') {
          releaseRequest(held, true,
            `resume '${name}': no transcript found for that name — nothing to resume `
            + '(it may never have run under that name, or it was renamed since). '
            + 'Pass "fallback":"spawn" to start a fresh one instead.');
          return;
        }
        const wm = workerModel();
        if (!wm) return;
        log(`spawn-inbox: resume '${name}' — no transcript; falling back to spawn as asked`);
        const started = await launchSpawn(name, prompt, { model: wm.model, launcherDefault: wm.launcherDefault, bus: true, ...c4Launch });
        if (started) releaseRequest(held, false); else releaseRequest(held, true, 'refused before it was typed (see the AIOS Glass log)');
      } else {
        // default: spawn. Optional model/tier — pick by cognitive load (Calibrate-Don't-Choose).
        const task = typeof req.task === 'string' ? req.task : '';
        // Collision guard: reveal a live same-name session rather than duplicate it.
        const live = (await listRunningAgents()).find((a) => a.name === name);
        if (live) {
          await revealAgentTerminal(name, live.pid);
          log(`spawn-inbox: '${name}' already running — revealed`);
          releaseRequest(held, false); return;
        }
        const refusal = firstPromptRefusal(task, busPlugins);   // a task is a message too (core/busText)
        if (refusal) { releaseRequest(held, true, `spawn '${name}' refused, no session was started: ${refusal}`); return; }
        const wm = workerModel();
        if (!wm) return;
        log(`spawn-inbox: spawning '${name}'${task ? ' with task' : ''}${wm.model ? ` [model ${wm.model}]` : ''}`);
        const started = await launchSpawn(name, task, { model: wm.model, launcherDefault: wm.launcherDefault, bus: true, ...c4Launch });
        if (started) releaseRequest(held, false); else releaseRequest(held, true, 'refused before it was typed (see the AIOS Glass log)');   // a refusal is a dead letter, never a silent success
      }
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      log(`spawn-inbox: '${action}' for '${name}' failed (${why})`);
      releaseRequest(held, true, `${action} failed: ${why}`);
    }
  };
  /* A bare `return` here would have been wrong: activate() continues past the bus to register
     the always-visible reopen button and more, so disabling the bus must not disable Glass.
     The guard therefore scopes the bus setup and leaves the rest of activation intact. */
  const busDisabled = process.env.AIOS_BUS_DISABLED === '1';
  if (!process.env.AIOS_BUS_DISABLED) warmResumeIndex();   // built in the background, before the first resume
  if (busDisabled) log('spawn-inbox: DISABLED by AIOS_BUS_DISABLED=1 — not watching, not draining, not surfacing dead letters');
  if (!busDisabled) {
  const spawnInboxWatcher = vscode.workspace.createFileSystemWatcher(
    new vscode.RelativePattern(vscode.Uri.file(spawnInboxDir), '*.json')
  );
  spawnInboxWatcher.onDidCreate((uri) => { void consumeSpawnRequest(uri.fsPath); });
  spawnInboxWatcher.onDidChange((uri) => { void consumeSpawnRequest(uri.fsPath); });
  context.subscriptions.push(spawnInboxWatcher);
  /* Dead letters, on activation and every five minutes. The comment below notes that
     `.undelivered` files are deliberately not RETRIED — correct, and precisely why they must
     be READ: nothing retries them and, until now, nothing reported them either. */
  surfaceDeadLetters();
  const deadLetterTimer = setInterval(surfaceDeadLetters, 5 * 60 * 1000);
  context.subscriptions.push({ dispose: () => clearInterval(deadLetterTimer) });
  // Drain any requests dropped while Glass was closed.
  prepareOpenRoots();   // contract 5: the root is resolved once, here
  draining = true;      // contract 5: an `open` already waiting at start is never shown late
  try {
    for (const f of fs.readdirSync(spawnInboxDir)) {
      // New requests dropped while Glass was closed…
      if (f.endsWith('.json')) { void consumeSpawnRequest(path.join(spawnInboxDir, f)); }
      // …and messages that were still WAITING for a busy target when the last session
      // ended. Because a claim renames rather than deletes, the work is recoverable:
      // this is the durability the in-memory hold never had. (`.undelivered` files are
      // deliberately NOT retried — they're an artifact for the human to look at.)
      else if (f.endsWith(HOLD_SUFFIX)) {
        log(`spawn-inbox: recovering held request ${f} from a previous session`);
        void consumeSpawnRequest(path.join(spawnInboxDir, f));
      }
    }
  } catch { /* empty/absent inbox */ }
  draining = false;
  /* Adoption also runs PERIODICALLY, not only at startup (review should-fix 8): a hold left by a
     surface that died would otherwise block its target until the next restart. consumeSpawnRequest
     applies canAdoptHold, so a live hold — ours or a sibling's — is never taken. */
  const holdSweep = setInterval(() => {
    try {
      for (const f of fs.readdirSync(spawnInboxDir)) if (f.endsWith(HOLD_SUFFIX)) void consumeSpawnRequest(path.join(spawnInboxDir, f));
    } catch { /* inbox gone */ }
  }, 5 * 60 * 1000);
  context.subscriptions.push({ dispose: () => clearInterval(holdSweep) });
  /* #90: a session of this window that stops on the usage limit (agents/limitRotate). */
  const limits = new LimitFollower<RunningAgent>({
    sessions: async () => (await listRunningAgents()).filter(isOperatorSession), inThisWindow: sessionsInMyTabs, account: currentAnthropicAccount, transcript: transcriptFor, rule: rotationRuleNow,
    swapLog: () => { try { return fs.readFileSync(path.join(claudeConfigDir(), 'swap-log.jsonl'), 'utf8'); } catch { return ''; } },
    switchTo: (email) => swapAccount(email, 'usage limit (AIOS Glass)'),
    resume: (name) => writeResume(spawnInboxDir, name),
    tell: (n) => { const text = limitText(n, t); void (n.say === 'switched' || n.say === 'changed' ? vscode.window.showInformationMessage(text) : vscode.window.showWarningMessage(text)); },
    log,
  });
  const limitTimer = setInterval(() => { void limits.tick().catch((e: unknown) => swallow('usage limit', e)); }, LIMIT_TICK_MS);
  context.subscriptions.push({ dispose: () => clearInterval(limitTimer) });
  /* And the waiting `*.json` themselves, every minute (The-AIOS/aios-app#218). A request Glass
     skips because it is addressed to another surface sends no further file event, so without this
     nothing asks `claimVerdict` again and its `retire` is never reached. Same consume as the
     watcher: one set of rules, one atomic rename per claim. */
  const stopInboxSweep = startInboxSweep(spawnInboxDir, (p) => { void consumeSpawnRequest(p); });
  context.subscriptions.push({ dispose: stopInboxSweep });
  }   // end if (!busDisabled)

  // Always-visible reopen button — survives moving the view to the secondary
  // side bar (which empties + hides the activity-bar container icon).
  const statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusItem.text = '$(aios-mark) AIOS Glass';
  statusItem.tooltip = 'Open AIOS Glass';
  statusItem.command = 'aios.openHome';
  statusItem.show();
  context.subscriptions.push(statusItem);

  // First-run: open the Getting Started walkthrough once.
  if (!context.globalState.get('aios.walkthroughShown')) {
    void context.globalState.update('aios.walkthroughShown', true);
    void vscode.commands.executeCommand('aios.openWalkthrough');
  }

  // Foam is recommended (renders [[wikilinks]] in your notes + powers the vault
  // graph) but NOT required — Glass works without it. Recommend it once if absent,
  // non-blocking. (Was a hard extensionDependency, which blocked activation on
  // editors whose engine is too old for the latest Foam — e.g. stock Antigravity.)
  if (!vscode.extensions.getExtension('foam.foam-vscode') && !context.globalState.get('aios.foamRecommended')) {
    void context.globalState.update('aios.foamRecommended', true);
    void vscode.window
      .showInformationMessage('AIOS Glass works best with Foam — it renders [[wikilinks]] in your notes and powers the vault graph. (Optional — Glass works without it.)', 'Install Foam')
      .then((pick) => { if (pick === 'Install Foam') void vscode.commands.executeCommand('workbench.extensions.installExtension', 'foam.foam-vscode'); });
  }

  if (!resolveCommandsDir()) {
    void vscode.window.showWarningMessage(
      'AIOS Glass: could not find plugins/aios/commands. Set the framework path.',
      'Set path'
    ).then((choice) => {
      if (choice === 'Set path') void vscode.commands.executeCommand('aios.setFrameworkPath');
    });
  }
}

export function deactivate(): void {
  /* Nothing here on purpose. The presence file is retracted by a DISPOSABLE registered next to
     the code that writes it (see announce, above) — the host disposes subscriptions on unload,
     window reload and extension update, whereas this function alone misses cases and would have
     to re-derive state it no longer holds. Cleanup belongs beside the thing it undoes. */
}
