/**
 * May a bus message be typed into this terminal now (aios-app#433)? The rules are the shared ones; what is Glass's own is what
 * it can see. Two cases:
 *
 *   · the terminal's screen is being read (bus/boxWatch): the box decides, as in the App. While it holds text that was not sent,
 *     the message waits and the text stays as it is.
 *   · it is not (the window was reloaded, the editor is older than 1.93, shell integration is off, or a dialog covers the box):
 *     the message waits while the operator is at that terminal, three minutes at most.
 */
import { COMPOSE_STALE_MS, mustWaitForBox, operatorAtTerminal, type PromptBox } from '@the-aios/surface-core/sendGuards';
import { boxHoldsMessage } from '@the-aios/surface-core/promptBox';

/** `changedAt`: when what the box holds last changed, as the reader saw it. `cut`: only a part of the text shows. */
export interface BoxLook { state: PromptBox; text: string; cut?: true; changedAt: number }

/** `type` it, press only `enter` (this message is already in the box, unsent), or `hold` and why. */
export type SendGate = { do: 'type' | 'enter'; holdSince?: number } | { do: 'hold'; why: 'box' | 'present'; holdSince?: number };

/** A typed message is on the screen well within this; a change after it is somebody else's. */
export const TYPED_SETTLES_MS = 3000;

export function sendGate(s: { look: BoxLook | undefined; typed: { text: string; at: number } | undefined; present: boolean; holdSince: number | undefined; now: number }): SendGate {
  if (s.look && s.look.state !== 'unknown') {
    if (s.typed && boxHoldsMessage(s.look.text, s.typed.text, s.look.changedAt <= s.typed.at + TYPED_SETTLES_MS, s.look.cut)) return { do: 'enter' };
    /* Glass sees no keys, so a box that just changed stands for a key just pressed. */
    return mustWaitForBox({ box: s.look.state, keysSinceSend: false, sinceKeyMs: s.now - s.look.changedAt }) ? { do: 'hold', why: 'box' } : { do: 'type' };
  }
  const at = operatorAtTerminal({ present: s.present, holdSince: s.holdSince, now: s.now, staleMs: COMPOSE_STALE_MS });
  return at.do === 'hold' ? { do: 'hold', why: 'present', holdSince: at.holdSince } : { do: 'type', holdSince: at.holdSince };
}
