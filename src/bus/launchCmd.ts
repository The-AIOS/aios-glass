/**
 * The `claude` command lines Glass types for a resume, Ask AIOS and the Health card's help session —
 * vscode-free so their shape is tested directly. Both may carry a "Read <file> and follow…" prompt
 * pointing into the private run dir; that dir is granted with `--add-dir` (aios#231, core/addDir),
 * placed straight after the binary because the flag is variadic.
 *
 * `shell` is the dialect of the terminal the line is typed into (core/spawnShell): the flags are the
 * claude binary's and the same everywhere, but PowerShell quotes differently from zsh and bash.
 */
import { addDirArgs } from '../core/addDir';
import { quoteFor, splitsAsNativeArg, type TypedShell } from '../core/spawnShell';

const addDir = (taskFile: string | undefined, shell: TypedShell): string =>
  addDirArgs(taskFile).map((a, i) => ` ${i ? quoteFor(a, shell) : a}`).join('');

/** `claude [--add-dir <run dir>] --resume <id> [extra…] [prompt]`. No --name, no --model: a resume keeps both. */
export function resumeCmd(bin: string, sessionId: string, extraArgs: string[], prompt: string, taskFile: string | undefined, shell: TypedShell): string {
  const q = (s: string) => quoteFor(s, shell);
  const extra = extraArgs.map((a) => ` ${q(a)}`).join('');   // contract 4: --effort / --settings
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
 * cmd.exe) goes by file, the way a spawn's task, a resume's prompt and Ask AIOS do, and the line points at it.
 * Anything else, every fixed slash command among it, is typed as before. `write` writes the private run file and
 * returns its path (bus/handoffDir writeHandoffFile); it throws when the file cannot be written safely, and nothing is
 * typed then.
 */
export function sessionLine(bin: string, name: string | undefined, text: string, shell: TypedShell,
  platform: NodeJS.Platform, write: (fileName: string, content: string) => string): string {
  const n = name && SESSION_NAME.test(name) ? name : '';
  let inline = text;
  let taskFile: string | undefined;
  if (splitsAsNativeArg(text, shell, platform)) {
    taskFile = write(`aios-session-task-${n || 'run'}.md`, text);
    inline = `Read ${taskFile} and follow the instructions inside.`;
  }
  return `${bin}${addDir(taskFile, shell)} ${n ? `--name ${n} ` : ''}${quoteFor(inline, shell)}`;
}
