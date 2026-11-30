/**
 * The shell a Glass terminal runs, decided once, so the dialect of every line Glass types matches the
 * shell that reads it (aios-glass#62). Pure: the platform, the editor's default shell
 * (`vscode.env.shell`), the environment and an existence check come in.
 *
 * Glass types `spawn …` and `claude …` lines into the terminals it opens. Opened with no shell, a
 * terminal runs the editor's default profile, which can be anything: Command Prompt reads none of the
 * quoting Glass writes, so a bus task holding `x & calc & rem` would run `calc`. So:
 *
 *   - a default Glass knows the dialect of (bash, sh, zsh, dash; PowerShell on Windows) is kept: the
 *     terminal opens in that profile, with the profile's own arguments (a login shell keeps its PATH),
 *     and the line is spelled for it;
 *   - any other default (cmd.exe, fish, nu, an unnamed one) is replaced by a PINNED shell Glass knows:
 *     Windows PowerShell on Windows (always present), else zsh, bash or sh, the first that exists
 *     (zsh first, the shell whose rc the spawn installer writes when $SHELL is not bash).
 */
import * as path from 'path';
import { typedShellFor, type TypedShell } from './spawnShell';

const POSIX = new Set(['bash', 'sh', 'zsh', 'dash']);
const POWERSHELL = new Set(['pwsh', 'powershell']);

/** A shell's program name: `C:\Program Files\Git\bin\bash.exe` → `bash`. */
export function shellProgram(shellPath: string | undefined): string {
  return String(shellPath ?? '').split(/[\\/]/).pop()!.toLowerCase().replace(/\.exe$/, '');
}

export interface GlassTerminalShell {
  /** The shell the terminal runs: the default's path, or the pinned one. */
  shellPath: string;
  /** Set only when Glass replaces the default: pass it to createTerminal. Unset keeps the default profile. */
  pinned?: string;
  /** The dialect of every line typed into it. */
  dialect: TypedShell;
}

export function glassTerminalShell(platform: NodeJS.Platform, defaultShell: string | undefined,
  env: Record<string, string | undefined>, exists: (p: string) => boolean): GlassTerminalShell {
  const prog = shellProgram(defaultShell);
  const known = !!defaultShell && (POSIX.has(prog) || (platform === 'win32' && POWERSHELL.has(prog)));
  if (known) return { shellPath: defaultShell!, dialect: typedShellFor(platform, defaultShell) };
  if (platform === 'win32') {
    const ps = path.win32.join(env.SystemRoot || env.windir || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    return { shellPath: ps, pinned: ps, dialect: 'powershell' };
  }
  const sh = ['/bin/zsh', '/bin/bash', '/bin/sh'].find((p) => exists(p)) ?? '/bin/sh';
  return { shellPath: sh, pinned: sh, dialect: 'posix' };
}
