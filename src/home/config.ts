import { resolveGlassTheme, shouldSyncToWorkbench } from './themeResolve';
import { ladderAfterRefresh } from '../core/modelLadder';
import { resolveBash } from './resolveBash';
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { frameworkRoot } from './vault';
import { claudeConfigDir, claudeJsonPath } from '../agents/claudeDir';
import { modelOptionsFrom, type ModelOption } from './modelOptions';
import { claudeLanguageChoice, claudeLanguageSuggestion } from '@the-aios/surface-core/claudeLanguage';
import { effectiveLocale } from '../i18n';
import { parseAvailability, rowsFromUserMd, nextDestination, type AccountRow } from '@the-aios/surface-core/accounts';
import { sessionScopeChoice, type SessionScopeChoice } from '../agents/running';
export type { SessionScopeChoice } from '../agents/running';
import { readSwapRule, readRotationSetting, readRotationAnswer, rotationSetArgs, type SwapRule, type RotationSetting, type RotationChange } from './swapRule';

/**
 * Read/write Claude Code's own global configuration. Glass surfaces these as
 * a Config card; the source of truth stays in Claude's files (`~/.claude.json`
 * for the signed-in account, `~/.claude/settings.json` for the default model).
 */

const globalSettingsPath = (): string => path.join(claudeConfigDir(), 'settings.json');

/** The currently signed-in Anthropic account email (from ~/.claude.json). */
export function currentAnthropicAccount(): string {
  try {
    const d = JSON.parse(fs.readFileSync(claudeJsonPath(), 'utf8'));
    return d?.oauthAccount?.emailAddress || '';
  } catch { return ''; }
}

function userMdPath(): string | undefined {
  const r = frameworkRoot();
  return r ? path.join(r, 'USER.md') : undefined;
}

/** Read USER.md → ## Settings → "Automatic updates" (default true if absent). */
export function automaticUpdates(): boolean {
  const p = userMdPath();
  if (!p) return true;
  try {
    const md = fs.readFileSync(p, 'utf8');
    const m = md.match(/automatic updates:\s*\**\s*(yes|no|on|off|true|false)/i);
    return m ? /^(yes|on|true)$/i.test(m[1]) : true;
  } catch { return true; }
}

/** Write the Automatic-updates setting; create the ## Settings section if absent (idempotent). */
export async function setAutomaticUpdates(on: boolean): Promise<void> {
  const p = userMdPath();
  if (!p) return;
  let md = '';
  try { md = fs.readFileSync(p, 'utf8'); } catch { /* new file */ }
  const val = on ? 'yes' : 'no';
  if (/automatic updates:/i.test(md)) {
    md = md.replace(/(automatic updates:\**\s*)(yes|no|on|off|true|false)/i, `$1${val}`);
  } else {
    const block = `## Settings\n\n> Operator preferences Claude and AIOS Glass read every session. Toggle from Glass's config (the cog).\n\n- **Automatic updates:** ${val} — when \`yes\`, \`/today\` and \`/close-day\` auto-pull framework updates when your vault is BEHIND; \`no\` = nudge only.\n\n`;
    if (/^## Session cascade/m.test(md)) md = md.replace(/^## Session cascade/m, block + '## Session cascade');
    else md = md.replace(/\s*$/, '\n') + '\n' + block;
  }
  fs.writeFileSync(p, md);
}

/** Rate-limit usage from the statusline cache (~/.claude/rate-limit-cache.json). */
export interface RateLimit { email: string; fiveHourPct: number; sevenDayPct: number; max: number; fiveHourResetsAt: number; sevenDayResetsAt: number; }
export function rateLimit(): RateLimit | undefined {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(claudeConfigDir(), 'rate-limit-cache.json'), 'utf8'));
    const f = Number(d.five_hour_pct) || 0;
    const s = Number(d.seven_day_pct) || 0;
    return {
      email: d.email || '', fiveHourPct: f, sevenDayPct: s, max: Math.max(f, s),
      // epoch seconds; 0 when the cache predates the fields
      fiveHourResetsAt: Number(d.five_hour_resets_at) || 0,
      sevenDayResetsAt: Number(d.seven_day_resets_at) || 0,
    };
  } catch { return undefined; }
}

// ── Anthropic accounts ─────────────────────────────────────────────────────
// The script owns the list and who can take you (see core/accounts.ts). Asking it starts a bash
// and a Python, and the Home panel asks on a 2s poll, so the panel reads the last answer and
// ACCOUNTS_MAX_AGE_MS decides when to ask again, in the background.
const ACCOUNTS_MAX_AGE_MS = 60_000;
let accountsCache: { rows: AccountRow[]; error: string; at: number; rule: SwapRule | null; rotation: RotationSetting | null } = { rows: [], error: '', at: 0, rule: null, rotation: null };
let accountsAsking: Promise<void> | undefined;

function identityScript(): string | undefined {
  const root = frameworkRoot();
  return root ? path.join(root, 'hooks', 'claude-identity', 'claude-identity.sh') : undefined;
}

/** Whether this framework has `--availability`. Checked by file and never by trying: an older
 *  script reads an unknown flag as an email to switch to, and captures the seat on the way. */
export function frameworkHasAvailability(): boolean {
  const script = identityScript();
  return !!script && fs.existsSync(path.join(path.dirname(script), '_accounts.py'));
}

/** Ask the script again. A failure keeps the last good rows and records why. */
export function refreshAccounts(): Promise<void> {
  if (!frameworkHasAvailability()) return Promise.resolve();
  if (accountsAsking) return accountsAsking;
  accountsAsking = new Promise<void>((resolve) => {
    /* Git Bash on Windows, never the bare word: that can be WSL's launcher, which cannot open a C:\\ path
       and has another home (review, 0.5.14). Same resolver as the App. */
    const bash = resolveBash();
    if (!bash) {
      accountsCache = { ...accountsCache, error: 'Git Bash not found. Install Git for Windows.', at: Date.now() };
      accountsAsking = undefined;
      resolve();
      return;
    }
    execFile(bash, [identityScript() as string, 'switch', '--availability'], { timeout: 20_000, windowsHide: true }, (err, out, stderr) => {
      const rows = err ? null : parseAvailability(out);
      accountsCache = rows
        ? { rows, error: '', at: Date.now(), rule: readSwapRule(out), rotation: readRotationSetting(out) }
        : { ...accountsCache, error: String(stderr || (err && err.message) || 'unreadable answer').trim().slice(0, 300), at: Date.now() };
      accountsAsking = undefined;
      resolve();
    });
  });
  return accountsAsking;
}

/** Has the script been asked at least once (answer or failure)? */
export function accountsAskedYet(): boolean {
  return accountsCache.at > 0;
}

/** Why the last ask failed, or ''. A malformed list must be seen, not read as "no accounts". */
export function accountsError(): string {
  return frameworkHasAvailability() ? accountsCache.error : '';
}

/** The accounts, from the last answer. Never blocks: a stale answer also asks for a new one. */
export function accountRows(): AccountRow[] {
  if (!frameworkHasAvailability()) {
    const root = frameworkRoot();
    if (!root) return [];
    try { return rowsFromUserMd(fs.readFileSync(path.join(root, 'USER.md'), 'utf8'), currentAnthropicAccount()); } catch { return []; }
  }
  if (Date.now() - accountsCache.at > ACCOUNTS_MAX_AGE_MS) void refreshAccounts();
  return accountsCache.rows;
}

/** Where the framework says to offer the swap, from the last answer; null when it does not say (an older framework). */
export function swapRule(): SwapRule | null {
  if (!frameworkHasAvailability()) return null;
  accountRows();   // a stale answer asks for a new one
  return accountsCache.rule;
}

/** The framework's rotation setting (#430), from the last answer; null when it does not send it (an older framework,
 *  which has no `rotation` command either, so the Config menu offers no editor). */
export function rotationSetting(): RotationSetting | null {
  if (!frameworkHasAvailability()) return null;
  accountRows();   // a stale answer asks for a new one
  return accountsCache.rotation;
}

/** What the usage-limit rule needs (#90), asked of the framework now. An answer that failed, or an older framework, reads as
 *  "not said" (`rotationEnabled: null`), and then nothing is switched. */
export async function rotationRuleNow(): Promise<{ rows: AccountRow[]; rotationEnabled: boolean | null; pausedUntil: number | null }> {
  await refreshAccounts();
  const c = accountsCache, said = frameworkHasAvailability() && !c.error;
  return { rows: said ? c.rows : [], rotationEnabled: said && c.rotation ? c.rotation.enabled.value : null, pausedUntil: said && c.rule ? c.rule.pausedUntil : null };
}

/** Change it through the framework's own command; Glass writes nothing itself. The swap button follows at once. */
export function setRotation(change: RotationChange): Promise<{ ok: boolean; setting: RotationSetting | null; message: string }> {
  const cur = frameworkHasAvailability() ? accountsCache.rotation : null;
  const built = rotationSetArgs(change, cur);
  if ('error' in built) return Promise.resolve({ ok: false, setting: cur, message: built.error });
  const bash = resolveBash();
  if (!bash) return Promise.resolve({ ok: false, setting: cur, message: 'Git Bash not found. Install Git for Windows.' });
  return new Promise((resolve) => {
    execFile(bash, [identityScript() as string, 'rotation', '--set', ...built.args], { timeout: 20_000, windowsHide: true }, (err, out, stderr) => {
      if (err) { resolve({ ok: false, setting: cur, message: String(stderr || err.message).trim().slice(0, 300) }); return; }
      const next = readRotationAnswer(out);
      if (next) accountsCache = { ...accountsCache, rotation: next };
      accountsChanged();
      resolve(next ? { ok: true, setting: next, message: '' } : { ok: false, setting: cur, message: 'unreadable answer' });
    });
  });
}

/** After a swap the cached answer still names the old seat as active: ask again now. An ask already
 *  in flight was started before the swap, so its answer is old too: ask once more after it. */
export function accountsChanged(): void {
  const again = (): void => { accountsCache = { ...accountsCache, at: 0 }; void refreshAccounts(); };
  if (accountsAsking) void accountsAsking.then(again); else again();
}

/** The account a swap should go to; '' when none can take you. */
export function nextAccount(): string {
  return nextDestination(accountRows(), currentAnthropicAccount());
}

export function anthropicAccounts(): string[] {
  return accountRows().map((r) => r.email);
}

export type { ModelOption } from './modelOptions';

/** The default-model picker's choices (home/modelOptions). From ~/.claude.json only the key
 *  `additionalModelOptionsCache` is read. */
export function modelOptions(): ModelOption[] {
  refreshFrameworkLadder();
  let extra: unknown;
  try { extra = (JSON.parse(fs.readFileSync(claudeJsonPath(), 'utf8')) as { additionalModelOptionsCache?: unknown })?.additionalModelOptionsCache; }
  catch { extra = undefined; }
  return modelOptionsFrom(extra, currentModel(), fwLadder.models);
}

/* The framework's ladder (resolve-tier --list and --launch-model judgment), read in the background and
   cached for five minutes so the menu never waits on a script; same rule as the AIOS App (aios-app#211). */
let fwLadder: { models: ModelOption[]; at: number } = { models: [], at: 0 };
let fwLadderAsking = false;
/* Found once per run: on Windows resolveBash() asks `where bash` synchronously (as in the App). */
let ladderBash: string | null | undefined;
function refreshFrameworkLadder(): void {
  if (fwLadderAsking || Date.now() - fwLadder.at < 5 * 60_000) return;
  const root = frameworkRoot();
  if (ladderBash === undefined) ladderBash = resolveBash();
  const bash = ladderBash;
  const hook = root ? ['hooks/pipeline/resolve-tier', 'hooks/resolve-tier'].map((r) => path.join(root, r)).find((f) => fs.existsSync(f)) : undefined;
  /* Every failure keeps what the menu already shows (ladderAfterRefresh); nothing here empties it. */
  if (!bash || !hook) { fwLadder = { models: fwLadder.models, at: Date.now() }; return; }
  fwLadderAsking = true;
  const run = (args: string[]) => new Promise<string | null>((res) =>
    execFile(bash, [hook, ...args], { timeout: 8000, windowsHide: true }, (err, out) => res(err ? null : String(out))));
  void (async () => {
    const list = await run(['--list']);
    const judgment = list === null ? null : await run(['--launch-model', 'judgment']);
    fwLadder = { models: ladderAfterRefresh(fwLadder.models, list, judgment), at: Date.now() };
  })().catch(() => { fwLadder = { models: fwLadder.models, at: Date.now() }; }).finally(() => { fwLadderAsking = false; });
}

export const MODE_OPTIONS = ['default', 'auto', 'acceptEdits', 'plan', 'bypassPermissions'];

export const TERMINAL_OPTIONS = ['auto', 'ask', 'active'];

export function currentTerminalMode(): string {
  return vscode.workspace.getConfiguration('aiosGlass').get<string>('terminalMode', 'auto') || 'auto';
}

export async function setTerminalMode(value: string): Promise<void> {
  await vscode.workspace.getConfiguration('aiosGlass').update('terminalMode', value, vscode.ConfigurationTarget.Global);
  void vscode.window.showInformationMessage(`AIOS Glass: terminal mode set to ${value}.`);
}

/** Glass Home panel language. `auto` follows the IDE display language. */
export type GlassLang = 'auto' | 'en' | 'es' | 'pt-br' | 'el' | 'fr';
export function currentLanguage(): GlassLang {
  return vscode.workspace.getConfiguration('aiosGlass').get<GlassLang>('language', 'auto') || 'auto';
}
export async function setLanguage(value: GlassLang): Promise<void> {
  await vscode.workspace.getConfiguration('aiosGlass').update('language', value, vscode.ConfigurationTarget.Global);
}

/** Whether to show secondary hint texts — button hints (.k) + header subtitles (.sub). Default true. */
export function showHints(): boolean {
  return vscode.workspace.getConfiguration('aiosGlass').get<boolean>('showHints', true);
}

export async function setShowHints(on: boolean): Promise<void> {
  await vscode.workspace.getConfiguration('aiosGlass').update('showHints', on, vscode.ConfigurationTarget.Global);
  void vscode.window.showInformationMessage(`AIOS Glass: secondary hints ${on ? 'shown' : 'hidden'}.`);
}

/** Whether to show the ISO week-number column in the Home calendar. Default true. */
export function showWeekNumbers(): boolean {
  return vscode.workspace.getConfiguration('aiosGlass').get<boolean>('showWeekNumbers', true);
}

export async function setShowWeekNumbers(on: boolean): Promise<void> {
  await vscode.workspace.getConfiguration('aiosGlass').update('showWeekNumbers', on, vscode.ConfigurationTarget.Global);
  void vscode.window.showInformationMessage(`AIOS Glass: calendar week numbers ${on ? 'shown' : 'hidden'}.`);
}

/** Which sessions Glass lists: every session ('all', the default: what Glass always listed) or the
 *  AIOS App's scope, per window ('app'). Read where the operator's sessions are listed (agents/operatorScope). */
export function sessionScope(): SessionScopeChoice {
  return sessionScopeChoice(vscode.workspace.getConfiguration('aiosGlass').get<string>('sessionScope', 'all'));
}

export async function setSessionScope(value: SessionScopeChoice): Promise<void> {
  await vscode.workspace.getConfiguration('aiosGlass').update('sessionScope', value, vscode.ConfigurationTarget.Global);
  void vscode.window.showInformationMessage(`AIOS Glass: sessions listed — ${value === 'app' ? "the App's scope, per window" : 'all'}.`);
}

/** How Glass opens a Markdown note on plain click — Calendar days AND Explorer files.
 *  'previewToSide' (Foam-rendered, beside the source — default) or 'editor' (raw source, faster).
 *  Legacy 'preview' (full-tab) migrates to 'previewToSide'. */
export type OpenNotesMode = 'previewToSide' | 'editor';
export function openNotesIn(): OpenNotesMode {
  return vscode.workspace.getConfiguration('aiosGlass').get<string>('openNotesIn', 'previewToSide') === 'editor' ? 'editor' : 'previewToSide';
}
export async function setOpenNotesIn(value: OpenNotesMode): Promise<void> {
  await vscode.workspace.getConfiguration('aiosGlass').update('openNotesIn', value, vscode.ConfigurationTarget.Global);
}

/** Whether the explorer shows dotfiles (.gitignore, .vscode, …). Default false. */
export function showHiddenFiles(): boolean {
  return vscode.workspace.getConfiguration('aiosGlass').get<boolean>('showHidden', false);
}

export async function setShowHidden(on: boolean): Promise<void> {
  await vscode.workspace.getConfiguration('aiosGlass').update('showHidden', on, vscode.ConfigurationTarget.Global);
}

/** Whether the Sessions card shows each session's process-tree RAM. Default true. */
export function showMemory(): boolean {
  return vscode.workspace.getConfiguration('aiosGlass').get<boolean>('showMemory', true);
}

export async function setShowMemory(on: boolean): Promise<void> {
  await vscode.workspace.getConfiguration('aiosGlass').update('showMemory', on, vscode.ConfigurationTarget.Global);
  void vscode.window.showInformationMessage(`AIOS Glass: session memory ${on ? 'shown' : 'hidden'}.`);
}

/** Whether the explorer follows the active editor (expand to + select it). Default true. */
export function autoReveal(): boolean {
  return vscode.workspace.getConfiguration('aiosGlass').get<boolean>('autoReveal', true);
}

export async function setAutoReveal(on: boolean): Promise<void> {
  await vscode.workspace.getConfiguration('aiosGlass').update('autoReveal', on, vscode.ConfigurationTarget.Global);
  void vscode.window.showInformationMessage(`AIOS Glass: auto-reveal active file ${on ? 'on' : 'off'}.`);
}

/** Explorer file icons — 'enhanced' (colorful per-type) or 'plain' (one neutral doc). */
export function fileIconsEnhanced(): boolean {
  return vscode.workspace.getConfiguration('aiosGlass').get<string>('fileIcons', 'enhanced') !== 'plain';
}

export async function setFileIcons(value: 'enhanced' | 'plain'): Promise<void> {
  await vscode.workspace.getConfiguration('aiosGlass').update('fileIcons', value, vscode.ConfigurationTarget.Global);
}

/** Glass surface theme, resolved. Shared across every Glass webview (Home + Files) so a single
 *  toggle reskins them all consistently. `auto` (the default) follows the editor's theme kind;
 *  an explicit 'dark'/'light' (what the sun/moon writes) always wins. */
export function currentTheme(): 'dark' | 'light' {
  return resolveGlassTheme(themePref(), vscode.window.activeColorTheme.kind);
}

/** The stored preference: 'auto' unless the operator picked. */
export function themePref(): 'auto' | 'dark' | 'light' {
  const v = vscode.workspace.getConfiguration('aiosGlass').get<string>('theme', 'auto');
  return v === 'dark' || v === 'light' ? v : 'auto';
}

/** The bundled workbench theme names, keyed by Glass mode. */
export const AIOS_WORKBENCH_THEME = { dark: 'AIOS Dark', light: 'AIOS Light' } as const;

/** The active VS Code workbench (editor) color theme. */
export function workbenchThemeName(): string {
  return vscode.workspace.getConfiguration('workbench').get<string>('colorTheme', '') || '';
}

/** Is the editor already on one of the AIOS workbench themes? (Gates the co-switch —
 *  we only ever touch the editor theme when the operator has opted into AIOS by
 *  selecting it; a personal theme like GitHub Dark / Tokyo Night is never hijacked.) */
export function isAiosWorkbenchTheme(): boolean {
  const t = workbenchThemeName();
  return t === AIOS_WORKBENCH_THEME.dark || t === AIOS_WORKBENCH_THEME.light;
}

export async function setTheme(value: 'dark' | 'light'): Promise<void> {
  await vscode.workspace.getConfiguration('aiosGlass').update('theme', value, vscode.ConfigurationTarget.Global);
  // Smart co-switch: move the EDITOR theme to match ONLY if it's already an AIOS theme.
  // Idempotent (skips a no-op write), so the reverse listener can't loop.
  if (isAiosWorkbenchTheme()) {
    const want = AIOS_WORKBENCH_THEME[value];
    if (workbenchThemeName() !== want) {
      await vscode.workspace.getConfiguration('workbench').update('colorTheme', want, vscode.ConfigurationTarget.Global);
    }
  }
}

/** Explicit "move into the AIOS theme" — sets BOTH Glass panels and the editor theme.
 *  This is the opt-in entry point (cog → Theme → AIOS Dark/Light); once the editor is
 *  on an AIOS theme, every later Glass flip co-switches it automatically. */
export async function setAiosTheme(value: 'dark' | 'light'): Promise<void> {
  await vscode.workspace.getConfiguration('aiosGlass').update('theme', value, vscode.ConfigurationTarget.Global);
  await vscode.workspace.getConfiguration('workbench').update('colorTheme', AIOS_WORKBENCH_THEME[value], vscode.ConfigurationTarget.Global);
  void vscode.window.showInformationMessage(`AIOS Glass: ${AIOS_WORKBENCH_THEME[value]} applied — Glass + IDE in lockstep.`);
}

/** The header sun/moon toggle.
 *  - On an AIOS theme → co-switch Glass + IDE, no prompt (you're clearly in AIOS).
 *  - On any other IDE theme → ALWAYS ask: Glass only, or switch the whole IDE to AIOS?
 *    No sticky memory — each toggle is a fresh choice, so you're never trapped in one mode
 *    (and the moment you pick Glass + IDE you're on AIOS, so it stops asking). */
export async function toggleTheme(mode: 'dark' | 'light'): Promise<void> {
  if (isAiosWorkbenchTheme()) { await setTheme(mode); return; } // co-switch handles the IDE
  const pick = await vscode.window.showQuickPick(
    [
      { label: '$(paintcan) Glass only', description: 'just the AIOS panels — keep your IDE theme', full: false },
      { label: '$(color-mode) Glass + IDE', description: 'switch the whole IDE with Glass (AIOS themes)', full: true }
    ],
    { title: 'Theme toggle — what should it switch?', placeHolder: 'Asked while your IDE is on a non-AIOS theme · pick Glass + IDE to stop asking' }
  );
  if (!pick) return; // cancelled → change nothing (the webview no longer flips optimistically)
  if (pick.full) await setAiosTheme(mode); else await setTheme(mode);
}

/** Reverse sync: when the editor theme becomes AIOS Dark/Light (picked via ⌘K⌘T or OS
 *  auto-detect), flip Glass panels to match. No-op for any non-AIOS theme, and skips a
 *  no-op write so it can't loop with setTheme's co-switch. Called from the config listener. */
export async function syncGlassToWorkbench(): Promise<void> {
  const t = workbenchThemeName();
  const mode = t === AIOS_WORKBENCH_THEME.dark ? 'dark' : t === AIOS_WORKBENCH_THEME.light ? 'light' : undefined;
  if (!shouldSyncToWorkbench(themePref(), mode, currentTheme())) return;   // never overwrites `auto`
  await vscode.workspace.getConfiguration('aiosGlass').update('theme', mode, vscode.ConfigurationTarget.Global);
}

/** Whether to show the contextual ritual nudge banner (morning/daytime/evening). Default true. */
export function showNudges(): boolean {
  return vscode.workspace.getConfiguration('aiosGlass').get<boolean>('showNudges', true);
}

export async function setShowNudges(on: boolean): Promise<void> {
  await vscode.workspace.getConfiguration('aiosGlass').update('showNudges', on, vscode.ConfigurationTarget.Global);
  void vscode.window.showInformationMessage(`AIOS Glass: ritual nudges ${on ? 'on' : 'off'}.`);
}

/** VS Code's native terminal tabs (terminal.integrated.tabs.enabled). Hide them to manage terminals from Glass. */
export function nativeTabsEnabled(): boolean {
  return vscode.workspace.getConfiguration('terminal.integrated.tabs').get<boolean>('enabled', true);
}

export async function setNativeTabs(on: boolean): Promise<void> {
  await vscode.workspace.getConfiguration('terminal.integrated.tabs').update('enabled', on, vscode.ConfigurationTarget.Global);
  void vscode.window.showInformationMessage(`AIOS Glass: native terminal tabs ${on ? 'shown' : 'hidden'}${on ? '' : ' — manage terminals from the Sessions card'}.`);
}

/** Reads Claude's global `remoteControlAtStartup` (~/.claude/settings.json). */
export function remoteControlOn(): boolean {
  try {
    const json = JSON.parse(fs.readFileSync(globalSettingsPath(), 'utf8'));
    return json?.remoteControlAtStartup !== false; // default on if unset
  } catch {
    return true;
  }
}

/** Writes Claude's global `remoteControlAtStartup` — not a Glass-local flag. */
export async function setRemoteControl(on: boolean): Promise<void> {
  const p = globalSettingsPath();
  let json: Record<string, any> = {};
  try {
    json = JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    // start fresh if missing/unparseable
  }
  json.remoteControlAtStartup = on;
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(json, null, 2) + '\n', 'utf8');
  void vscode.window.showInformationMessage(`AIOS Glass: remote control at startup ${on ? 'enabled' : 'disabled'} (global).`);
}

/* Claude's language: its own choice, beside Glass's (parity with the AIOS App 0.17.0, core/claudeLanguage.ts, byte-identical).
   Claude Code's `language` setting outranks any CLAUDE.md asking Claude to match the operator, so following Glass's
   language would make a Spanish Glass answer English prompts in Spanish with nothing saying why (the App's hand test).
   Glass writes it only on the operator's pick, in the vault's LOCAL store (`<root>/.claude/settings.local.json`), the one
   every session launched from the vault reads first; after a Glass language change it only ASKS (configMenu.ts). */
const readJsonFile = (p: string): Record<string, unknown> => {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')) as Record<string, unknown>; } catch { return {}; }
};
/* For a WRITER: absent or empty is {} (start fresh); a file that exists and does not parse is null, so the writer refuses
   rather than replace it, and with it every permission rule the operator had (the App's 0.17.0 review). */
function readJsonForWrite(p: string): Record<string, unknown> | null {
  let raw: string;
  try { raw = fs.readFileSync(p, 'utf8'); } catch { return {}; }
  if (!raw.trim()) return {};
  try { const j = JSON.parse(raw); return j && typeof j === 'object' && !Array.isArray(j) ? j : null; } catch { return null; }
}

/** Claude's language now: the vault's own value, a value in Claude's project or user settings, and what matching
 *  Glass's CURRENT language would write (null when there is nothing to ask). Never throws. */
export function getClaudeLanguage(): { local: string | null; elsewhere: string | null; suggest: { value: string | null } | null } {
  try {
    const r = frameworkRoot();
    const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
    const l = r ? s(readJsonFile(path.join(r, '.claude', 'settings.local.json')).language) : null;
    const e = s(r ? readJsonFile(path.join(r, '.claude', 'settings.json')).language : undefined) ?? s(readJsonFile(globalSettingsPath()).language);
    const sg = claudeLanguageSuggestion(effectiveLocale(), l ?? e);
    /* Back to "the language you write in" cannot be done from here when the value lives in Claude's own settings. */
    return { local: l, elsewhere: e, suggest: sg && sg.value === null && !l ? null : sg };
  } catch { return { local: null, elsewhere: null, suggest: null }; }
}

/** Write the operator's pick: a listed language, or null to remove the key. False when it is not a choice, there is no
 *  vault, or the settings file does not parse (left as it was). Nothing calls it on activation or a language change. */
export function setClaudeLanguage(v: unknown): boolean {
  const choice = claudeLanguageChoice(v);
  if (choice === undefined) return false;
  try {
    const r = frameworkRoot();
    if (!r || !fs.existsSync(r)) return false;
    const p = path.join(r, '.claude', 'settings.local.json');
    const j = readJsonForWrite(p);
    if (!j) return false;
    if (choice === null) delete j.language; else j.language = choice;
    fs.mkdirSync(path.dirname(p), { recursive: true });
    const tmp = p + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(j, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, p);
    return true;
  } catch { return false; }
}

export function currentAccount(): string {
  try {
    const json = JSON.parse(fs.readFileSync(claudeJsonPath(), 'utf8'));
    return json?.oauthAccount?.emailAddress ?? '';
  } catch {
    return '';
  }
}

export function currentModel(): string {
  try {
    const json = JSON.parse(fs.readFileSync(globalSettingsPath(), 'utf8'));
    return typeof json?.model === 'string' ? json.model : '';
  } catch {
    return '';
  }
}

export function currentMode(): string {
  try {
    const json = JSON.parse(fs.readFileSync(globalSettingsPath(), 'utf8'));
    const m = json?.permissions?.defaultMode;
    return typeof m === 'string' ? m : 'default';
  } catch {
    return 'default';
  }
}

/** Pretty label for a model value (falls back to the raw value). */
export function modelLabel(value: string): string {
  if (!value) return 'default';
  return modelOptions().find((m) => m.value === value)?.label ?? value;
}

/**
 * Set (or clear) the default model in `~/.claude/settings.json`. Preserves
 * the rest of the file; creates a minimal file if absent.
 */
export async function setGlobalModel(value: string): Promise<void> {
  const p = globalSettingsPath();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    // missing or unparseable — start fresh (rare; settings.json is usually present)
  }
  if (value) json.model = value;
  else delete json.model;

  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(json, null, 2) + '\n', 'utf8');
  void vscode.window.showInformationMessage(
    value ? `AIOS Glass: default model set to ${modelLabel(value)}.` : 'AIOS Glass: model override cleared.'
  );
}

/**
 * Set the global default permission mode in `~/.claude/settings.json`
 * (`permissions.defaultMode`). Merges into the existing permissions object so
 * allow-lists are preserved; Claude reads this natively on launch.
 */
export async function setMode(value: string): Promise<void> {
  const p = globalSettingsPath();
  let json: Record<string, any> = {};
  try {
    json = JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    // start fresh if missing/unparseable
  }
  const permissions = (json.permissions && typeof json.permissions === 'object') ? json.permissions : {};
  permissions.defaultMode = value;
  json.permissions = permissions;

  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(json, null, 2) + '\n', 'utf8');
  void vscode.window.showInformationMessage(`AIOS Glass: permission mode set to ${value}.`);
}
