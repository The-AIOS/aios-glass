/**
 * Which roots the spawn-inbox `open` check gets (contract 5). No `vscode` here, so it is tested directly.
 *
 * frameworkRoot() is resolved (expandHome follows links), so with `~/aios` a link to the real folder, a path a session
 * gives through `~/aios` failed the check: the written spelling has to go in too (0.6.0 hand test, G2). But only when
 * it IS that folder. frameworkRoot() falls through to the workspace folder when the configured path holds no
 * plugins/aios/commands, and the written path must not then become a second root of its own: open could show files
 * from a folder that is not the AIOS folder (security, aios-glass#88).
 */
import * as fs from 'fs';

export function openRootList(
  fw: string | undefined,
  written: string | undefined,
  real: (p: string) => string = (p) => fs.realpathSync.native(p),
): string[] {
  if (!fw) return [];
  if (!written || written === fw) return [fw];
  try {
    return real(written) === real(fw) ? [written, fw] : [fw];   // the same folder by another spelling
  } catch {
    return [fw];   // missing or unreadable: never a root
  }
}
