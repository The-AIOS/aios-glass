import { hasControlChar } from '@the-aios/surface-core/busPayload';

/**
 * The one check before Glass types a line into a terminal: true when the text must NOT be typed (it
 * holds a control character, core/busPayload CONTROL_CHAR: the line editor acts on one as a key,
 * whatever the quoting). A refusal is reported through `refused` with the message to show. Pure, so
 * a test runs the real check (rituals/runner's untypable is only this with the log and the notice).
 */
export function refuseTyping(text: string, what: string, refused: (logLine: string, notice: string) => void): boolean {
  if (!hasControlChar(text)) return false;
  refused(`${what}: REFUSED, it holds a control character and is never typed into a terminal`,
    `AIOS Glass: ${what} was not run: it holds a control character, which is never typed into a terminal.`);
  return true;
}
