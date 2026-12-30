/**
 * The `claude` command lines Glass types for a resume, Ask AIOS and the Health card's help session —
 * vscode-free so their shape is tested directly. Both may carry a "Read <file> and follow…" prompt
 * pointing into the private run dir; that dir is granted with `--add-dir` (aios#231, core/addDir),
 * placed straight after the binary because the flag is variadic.
 *
 * `shell` is the dialect of the terminal the line is typed into (core/spawnShell): the flags are the
 * claude binary's and the same everywhere, but PowerShell quotes differently from zsh and bash.
 */
import { addDirArgs } from '@the-aios/surface-core/addDir';
import { quoteFor, splitsAsNativeArg, type TypedShell } from '../core/spawnShell';

const addDir = (taskFile: string | undefined, shell: TypedShell): string =>
  addDirArgs(taskFile).map((a, i) => ` ${i ? quoteFor(a, shell) : a}`).join('');

/**
 * How a prompt that went by file reaches a resumed session (The-AIOS/aios-app#212; the App's
 * core/commandBus TaskTransport is the same rule).
 *
 *  · 'shell': the terminal's shell reads the file into the prompt argument (shellReadArg). The session
 *    gets the prompt itself and is granted nothing.
 *  · 'read': the session is told to read the file and is granted its folder with `--add-dir` (aios#231).
 *
 * WHY 'shell' EXISTS. Claude Code asks "Is this a directory you created or one you trust?" for every
 * folder a launch adds that it has not seen, and every handoff folder is new by design. A bus resume
 * opens with nobody at the terminal, so it sat on that question: no registry entry, no transcript,
 * unreachable by `send` and `kill`. Trusting ~/.aios/run once (canonical aios#323) only helps an
 * operator who has done it. A session that is granted nothing has nothing to be asked about.
 *
 * 'read' stays where the shell cannot hand the text over intact:
 *  · Windows, whatever the dialect. PowerShell 5.1 splits an argument at an embedded `"`, and Git
 *    Bash hands `claude.cmd` to cmd.exe, which reads the escaped quote differently (core/spawnShell).
 *  · A prompt too big for one argument: Linux caps one at 128 KiB (MAX_ARG_STRLEN).
 *  · A prompt that starts with `-`. As the prompt argument `claude` would parse it as an option: one
 *    reading `--permission-mode=bypassPermissions` would set that mode, not be read. The read-the-file
 *    line can never start with one.
 */
export type TaskTransport = 'shell' | 'read';

/** The largest prompt, in UTF-8 bytes, handed over as one argument. Well under Linux's 128 KiB. */
export const MAX_SHELL_TASK_BYTES = 100_000;

/** Glass terminals type POSIX or PowerShell only (core/terminalShell pins anything else), so the dialect decides. */
export function taskTransport(text: string, platform: NodeJS.Platform, shell: TypedShell): TaskTransport {
  if (platform === 'win32' || shell !== 'posix' || text.startsWith('-')) return 'read';
  return Buffer.byteLength(text, 'utf8') <= MAX_SHELL_TASK_BYTES ? 'shell' : 'read';
}

/**
 * The prompt argument that has the terminal's POSIX shell read `file` before `claude` starts. Inside
 * `"$( )"` the output is neither split nor globbed, and `$`, backticks and quotes in it are not
 * expanded again, so the prompt arrives as one argument exactly as written; only trailing newlines
 * are dropped. `command` skips an alias or function named `cat`: zsh expands aliases inside `$( )`.
 */
export function shellReadArg(file: string): string {
  return `"$(command cat ${quoteFor(file, 'posix')})"`;
}

/**
 * `claude [--add-dir <run dir>] --resume <id> [extra…] [prompt]`. No --name, no --model: a resume keeps both.
 * With `via` 'shell' and a `taskFile`, the shell reads the file into the prompt and no folder is granted.
 */
export function resumeCmd(bin: string, sessionId: string, extraArgs: string[], prompt: string, taskFile: string | undefined, shell: TypedShell, via?: TaskTransport): string {
  const q = (s: string) => quoteFor(s, shell);
  const extra = extraArgs.map((a) => ` ${q(a)}`).join('');   // contract 4: --effort / --settings
  if (taskFile && via === 'shell') return `${bin} --resume ${q(sessionId)}${extra} ${shellReadArg(taskFile)}`;
  return `${bin}${addDir(taskFile, shell)} --resume ${q(sessionId)}${extra}${prompt ? ` ${q(prompt)}` : ''}`;
}

/** The Health card's help session: `default` permission mode so it asks before every command. */
export function healthHelpCmd(bin: string, taskFile: string, prompt: string, shell: TypedShell): string {
  return `${bin}${addDir(taskFile, shell)} --permission-mode default --name health-help ${quoteFor(prompt, shell)}`;
}

/** Ask AIOS: `claude [--add-dir <run dir>] --name <name> <prompt>`; the prompt points at `taskFile` when it went by file. */
export function askCmd(bin: string, name: string, prompt: string, taskFile: string | undefined, shell: TypedShell): string {
  return `${bin}${addDir(taskFile, shell)} --name ${quoteFor(name, shell)} ${quoteFor(prompt, shell)}`;
}

/** A session name runInSession may put on the line unquoted, as before. */
const SESSION_NAME = /^[a-z0-9][a-z0-9-]*$/;

/**
 * runInSession's line for a new session (aios-glass#72): `claude [--add-dir <run dir>] [--name <name>] <text>`.
 * Text the terminal's shell would split or expand on its way to `claude` (core/spawnShell splitsAsNativeArg: a `"`
 * or a trailing `\` in PowerShell; `" % & | < > ^ !` in Git Bash on Windows, where npm's claude.cmd goes through
 * cmd.exe) goes by file, the way a spawn's task, a resume's prompt and Ask AIOS do, and the line points at it. Text
 * that starts with `-` goes by file too, as a resume's prompt does (taskTransport above); the pointer never starts with
 * one. Anything else, every fixed slash command among it, is typed as before. `write` writes the private run file and
 * returns its path (bus/handoffDir writeHandoffFile); it throws when the file cannot be written safely, and nothing is
 * typed then. `maxInline`: a longer text goes by file too, for a caller whose text can be of any length.
 */
export function sessionLine(bin: string, name: string | undefined, text: string, shell: TypedShell,
  platform: NodeJS.Platform, write: (fileName: string, content: string) => string, maxInline = Infinity): string {
  const n = name && SESSION_NAME.test(name) ? name : '';
  let inline = text;
  let taskFile: string | undefined;
  if (text.startsWith('-') || text.length > maxInline || splitsAsNativeArg(text, shell, platform)) {
    taskFile = write(`aios-session-task-${n || 'run'}.md`, text);
    inline = `Read ${taskFile} and follow the instructions inside.`;
  }
  return `${bin}${addDir(taskFile, shell)} ${n ? `--name ${n} ` : ''}${quoteFor(inline, shell)}`;
}
