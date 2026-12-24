/**
 * #89: settings that only the user's (or machine's) own settings may set, never a workspace: `aiosGlass.frameworkPath`
 * and `aiosGlass.claudeCommand`.
 *
 * Both are declared `"scope": "machine"`, so VS Code drops them from workspace and folder settings. These readers take the
 * value from `inspect()`: the user value, else the default, never a workspace value, even where VS Code would still pass
 * one through. No vscode import: tested directly.
 */

/** The fields of `WorkspaceConfiguration.inspect()` these read. */
export interface FrameworkPathInspect {
  defaultValue?: unknown;
  globalValue?: unknown;
  workspaceValue?: unknown;
  workspaceFolderValue?: unknown;
}

export const FRAMEWORK_PATH_DEFAULT = '~/aios';
export const CLAUDE_COMMAND_DEFAULT = 'claude';

/** A string setting from user settings, else the declared default, else `fallback`. A workspace's value is never used. */
function userOrDefault(i: FrameworkPathInspect | undefined, fallback: string): string {
  if (typeof i?.globalValue === 'string') return i.globalValue;
  if (typeof i?.defaultValue === 'string') return i.defaultValue;
  return fallback;
}

/** The framework path from user settings, else the declared default. A workspace's value is never used. */
export function machineFrameworkPath(i: FrameworkPathInspect | undefined): string {
  return userOrDefault(i, FRAMEWORK_PATH_DEFAULT);
}

/** The command that starts Claude Code, from user settings, else the default; an empty value means the default, as before. */
export function machineClaudeCommand(i: FrameworkPathInspect | undefined): string {
  return userOrDefault(i, CLAUDE_COMMAND_DEFAULT) || CLAUDE_COMMAND_DEFAULT;
}

/** The user-only settings, each with the notice shown when a workspace's settings still set it. */
export const WORKSPACE_FRAMEWORK_PATH_NOTICE =
  'AIOS Glass ignores aiosGlass.frameworkPath in this workspace\'s settings. It reads the framework folder from your user settings only.';
export const WORKSPACE_CLAUDE_COMMAND_NOTICE =
  'AIOS Glass ignores aiosGlass.claudeCommand in this workspace\'s settings. It reads the command that starts Claude Code from your user settings only.';
export const USER_ONLY_SETTINGS: readonly { key: string; notice: string }[] = [
  { key: 'aiosGlass.frameworkPath', notice: WORKSPACE_FRAMEWORK_PATH_NOTICE },
  { key: 'aiosGlass.claudeCommand', notice: WORKSPACE_CLAUDE_COMMAND_NOTICE },
];

/**
 * Whether a workspace settings file's text sets `key` (`.vscode/settings.json`, or a `.code-workspace` file). Read as
 * text, because VS Code no longer reports a machine-scoped value from those files: only for a one-line notice.
 */
export const mentionsSetting = (text: string, key: string): boolean =>
  new RegExp(`"${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\s*:`).test(text);
export const mentionsFrameworkPath = (text: string): boolean => mentionsSetting(text, 'aiosGlass.frameworkPath');
