/**
 * #89: where Glass finds the framework comes only from the user's (or machine's) own settings, never from a workspace.
 *
 * `aiosGlass.frameworkPath` is declared `"scope": "machine"`, so VS Code drops it from workspace and folder settings. This
 * reads the setting through `inspect()` and takes the user value or the default, never a workspace value, so a workspace
 * cannot choose the folder even where VS Code would still pass one through. No vscode import: tested directly.
 */

/** The fields of `WorkspaceConfiguration.inspect()` this reads. */
export interface FrameworkPathInspect {
  defaultValue?: unknown;
  globalValue?: unknown;
  workspaceValue?: unknown;
  workspaceFolderValue?: unknown;
}

export const FRAMEWORK_PATH_DEFAULT = '~/aios';

/** The framework path from user settings, else the declared default. A workspace's value is never used. */
export function machineFrameworkPath(i: FrameworkPathInspect | undefined): string {
  if (typeof i?.globalValue === 'string') return i.globalValue;
  if (typeof i?.defaultValue === 'string') return i.defaultValue;
  return FRAMEWORK_PATH_DEFAULT;
}

/**
 * Whether a workspace settings file's text sets the key (`.vscode/settings.json`, or a `.code-workspace` file). Read as
 * text, because VS Code no longer reports a machine-scoped value from those files: only for a one-line notice.
 */
export const mentionsFrameworkPath = (text: string): boolean => /"aiosGlass\.frameworkPath"\s*:/.test(text);

export const WORKSPACE_FRAMEWORK_PATH_NOTICE =
  'AIOS Glass ignores aiosGlass.frameworkPath in this workspace\'s settings. It reads the framework folder from your user settings only.';
