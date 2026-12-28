import * as fs from 'fs';
import * as path from 'path';

/**
 * Today's daily note under `<calendar>/YYYY-MM/`, or undefined when there is none. The number on the badge, the list behind
 * Go with agents and the \u{1F680} mark all come from it: an older note's tasks are not today's. The App reads the same one.
 */
export function todaysNote(calendar: string, now: Date): string | undefined {
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const p = path.join(calendar, day.slice(0, 7), `${day}.md`);
  try { return fs.statSync(p).isFile() ? p : undefined; } catch { return undefined; }
}
