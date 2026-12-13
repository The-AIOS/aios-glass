/**
 * The environment every terminal Glass opens starts from (aios-glass#70). Pure, so a test can read it.
 *
 * An editor started from inside a Claude Code session hands that session's variables to every terminal it
 * opens. Two of them change a `claude` started there:
 *
 *   - CLAUDE_CODE_CHILD_SESSION: the session runs as a child of the outer one. It keeps no transcript, no
 *     prompt history and no resume, so it gets no registry name and is missing from the sessions list, the
 *     bus and `whoami`. The App removes it for every pane (termEnv, src/main/main.ts in aios-app).
 *   - CLAUDE_AGENT_NAME: `whoami`'s fallback, so a session started without `--name` would answer with the
 *     outer session's name and take its role.
 *
 * `null` removes a variable from the terminal's environment (vscode TerminalOptions.env).
 */
import { DIALECT_ENV } from './terminalShell';

export const INHERITED_SESSION_VARS = ['CLAUDE_CODE_CHILD_SESSION', 'CLAUDE_AGENT_NAME'] as const;

type TermEnv = Record<string, string | null>;

function cleared(): TermEnv {
  const env: TermEnv = {};
  for (const k of INHERITED_SESSION_VARS) env[k] = null;
  return env;
}

/**
 * A terminal the operator opens (the New Terminal command, Home's terminal button, the Files view's "open a
 * terminal here"): it keeps the operator's own shell profile, and only what it inherited is removed. It is
 * not marked AIOS_GLASS_TERM: that marker says Glass may type into the terminal in a dialect it knows
 * (aios-glass#62), and a plain terminal may run a shell Glass does not speak.
 */
export function plainTerminalEnv(): TermEnv {
  return cleared();
}

/**
 * A terminal Glass opens to run a session or a ritual (rituals/runner.ts newTerminal), in a shell Glass
 * chose (core/terminalShell):
 *   - AIOS_GLASS_TERM marks it, so the `spawn` wrapper boots a worker in place, and Glass may type into it.
 *   - AIOS_GLASS_DIALECT (DIALECT_ENV) records the dialect of the shell it runs, read back by every line typed into
 *     it later (aios-glass#62).
 *   - CLAUDE_CODE_FORCE_SESSION_PERSIST: kept as it was. Claude Code 2.1.333 reads only
 *     CLAUDE_CODE_FORCE_SESSION_PERSISTENCE, so this one does nothing; the removal above is what keeps the
 *     record. Turning the real setting on is its own decision, not part of this fix.
 */
export function sessionTerminalEnv(dialect: string): TermEnv {
  return { AIOS_GLASS_TERM: '1', [DIALECT_ENV]: dialect, ...cleared(), CLAUDE_CODE_FORCE_SESSION_PERSIST: '1' };
}
