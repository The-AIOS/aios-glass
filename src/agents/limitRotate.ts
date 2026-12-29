/**
 * When a session stops on Claude Code's usage limit: switch accounts if the rule allows it, and tell what stopped to continue
 * (#90, as the AIOS App does since The-AIOS/aios-app#357). Every rule is in @the-aios/surface-core/limitRotate; this follows
 * the transcripts and acts. vscode-free: the window's side is in `LimitDeps`.
 *
 *   - Only the sessions in this window's terminals. Another window, or the App, looks after its own.
 *   - Each transcript is read from where it stood when first seen, so a limit from before that is history, not a trigger.
 *   - A stop under the current account asks the rule: rotation on, not paused, cooldown passed, and an account the framework
 *     calls available. Then the framework's own switch, which is the one lock between windows, the App and the quota watcher.
 *   - Once the account has changed, whoever changed it, each stopped session gets one resume line through the spawn inbox.
 */
import * as fs from 'fs';
import * as path from 'path';
import { RESUME_LINE, limitDecision, lastSwapAt, limitHitOf, scanAppended, toResume, type LimitHit, type LimitRuleInput, type Stopped } from '@the-aios/surface-core/limitRotate';

export const LIMIT_TICK_MS = 15_000;
/** A stop the rule kept (cooldown, pause, no account yet) is asked again this often while the session stays stopped. */
const ASK_AGAIN_MS = 5 * 60_000;
const MAX_READ = 8 * 1024 * 1024;
/** A stop read earlier, put in front of what the session appends: the shared scan calls a prompt "moved on" only after a limit. */
const A_STOP = JSON.stringify({ type: 'assistant', isApiErrorMessage: true, error: 'rate_limit', message: { content: "You've hit your 5-hour limit" } });
/** User records that start no turn: a local command (/login, /usage), its output, and Esc. The session is still stopped after them. */
const NO_TURN = /^\s*(<command-name>|<local-command-|\[Request interrupted)/;

/** As in the App (The-AIOS/aios-app#463), until the shared package has it. Where a session stands after what it appended: stopped on a limit in it, moved on (a prompt, or an answer, came after its
 *  limit), or null for no change. `was`: it had stopped before. The rule is the shared scan's; what it does not know is above. */
export function afterAppended(text: string, was: boolean): LimitHit | 'movedOn' | null {
  let limit = false, answered = false;
  const kept = text.split('\n').filter((line) => {
    let r: { type?: string; isSidechain?: boolean; isApiErrorMessage?: boolean; message?: { model?: string; content?: unknown } } | null;
    try { r = JSON.parse(line); } catch { return false; }
    if (limitHitOf(r)) { limit = true; answered = false; } else if (r?.type === 'assistant' && !r.isApiErrorMessage && !r.isSidechain && r.message?.model !== '<synthetic>') answered = true;
    const c = r?.message?.content, said = Array.isArray(c) ? (c.find((p) => p?.type === 'text') as { text?: unknown } | undefined)?.text : c;
    return !(r?.type === 'user' && typeof said === 'string' && NO_TURN.test(said));
  });
  if (!limit && !was) return null;
  const s = scanAppended([...(was ? [A_STOP] : []), ...kept].join('\n'));
  return answered || s.movedOn ? 'movedOn' : limit ? s.stopped : null;
}

/** What the operator is told, in English: the keys of l10n/bundle.l10n.*.json. */
export const LIMIT_SAYS = {
  fiveHour: '5-hour',
  weekly: 'weekly',
  switched: 'Switched to the next account after a session hit its {kind} limit; resumed {n} sessions.',
  switched1: 'Switched to the next account after a session hit its {kind} limit; resumed 1 session.',
  switched0: 'Switched to the next account after a session hit its {kind} limit, but no session was resumed. Type “continue” in each one that stopped.',
  changed: 'The account changed; resumed {n} sessions that had stopped on the usage limit.',
  changed1: 'The account changed; resumed 1 session that had stopped on the usage limit.',
  changed0: 'The account changed, but no session was resumed. Type “continue” in each one that stopped on the usage limit.',
  noAccount: 'A session hit its {kind} limit (resets {resets}). No other account is available, so nothing was switched.',
  noAccountNoReset: 'A session hit its {kind} limit. No other account is available, so nothing was switched.',
  switchFailed: 'A session hit its {kind} limit, and switching to the next account failed. Switch by hand in Config: {action}.',
} as const;
export type LimitNotice = { say: 'switched' | 'changed' | 'noAccount' | 'noAccountNoReset' | 'switchFailed'; kind: 'fiveHour' | 'weekly'; n?: number; resets?: string };

/** The notice in the operator's language. One session and none have words of their own, the App's (The-AIOS/aios-app#465). */
export function limitText(n: LimitNotice, t: (s: string) => string): string {
  const say = (n.say === 'switched' || n.say === 'changed') && (n.n ?? 0) < 2 ? (`${n.say}${n.n === 1 ? 1 : 0}` as const) : n.say;
  return t(LIMIT_SAYS[say]).replace('{kind}', t(LIMIT_SAYS[n.kind])).replace('{n}', String(n.n ?? 0)).replace('{resets}', n.resets ?? '').replace('{action}', t('Swap account'));
}

/** One resume line to a session of this window, through the spawn inbox: written whole, then named .json. The bus delivers it
 *  when the session is idle and its input box holds nothing. */
export function writeResume(inbox: string, name: string): boolean {
  if (!name || name === '(unnamed)') return false;
  try {
    const base = `${name.replace(/[^a-z0-9-]/gi, '-').slice(0, 40)}-limit-resume-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const tmp = path.join(inbox, `.${base}.tmp`);
    fs.writeFileSync(tmp, JSON.stringify({ action: 'send', name, from: 'aios-glass-limit', surface: 'glass', prompt: RESUME_LINE }));
    fs.renameSync(tmp, path.join(inbox, `${base}.json`));
    return true;
  } catch { return false; }
}

export interface LimitSession { sessionId: string; name: string; pid: number }
export interface LimitDeps<S extends LimitSession = LimitSession> {
  sessions(): Promise<readonly S[]>;
  /** Which of them run in a terminal of this window. Asked only while a session is stopped: it reads the process table. */
  inThisWindow(all: readonly S[]): Promise<ReadonlySet<string>>;
  account(): string;
  transcript(sessionId: string): string | undefined;
  /** The framework's answer, asked now. */
  rule(): Promise<Pick<LimitRuleInput, 'rotationEnabled' | 'pausedUntil' | 'rows'>>;
  swapLog(): string;
  /** `busy`: another switch is running, and this one changed nothing. */
  switchTo(email: string): Promise<{ ok: boolean; busy?: boolean; message?: string }>;
  resume(name: string): boolean;
  tell(n: LimitNotice): void;
  log(line: string): void;
  now?(): number;
}

export class LimitFollower<S extends LimitSession> {
  private readonly offsets = new Map<string, number>();
  private readonly stopped = new Map<string, Stopped & { name: string; askedAt: number; told: boolean }>();
  private lastAccount = '';
  private changedAt = 0;
  private switchedAt = 0;
  private running = false;
  constructor(private readonly d: LimitDeps<S>) {}

  /** One look. A look that is still running (the framework's answer takes seconds) is never overlapped. */
  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try { await this.look(); } finally { this.running = false; }
  }

  private now(): number { return this.d.now ? this.d.now() : Date.now(); }

  /** What the session appended since the last look; '' the first time (that sets the starting point). */
  private appended(id: string): string {
    const f = this.d.transcript(id);
    if (!f) return '';
    try {
      const size = fs.statSync(f).size, from = this.offsets.get(id);
      if (from === undefined || size <= from) { this.offsets.set(id, size); return ''; }   // first seen, unchanged, or rewritten
      const len = Math.min(size - from, MAX_READ), buf = Buffer.alloc(len), fd = fs.openSync(f, 'r');
      try { fs.readSync(fd, buf, 0, len, size - len); } finally { fs.closeSync(fd); }
      this.offsets.set(id, size);
      const text = buf.toString('utf8');
      return size - from > MAX_READ ? text.slice(text.indexOf('\n') + 1) : text;   // a cut first line is not a record
    } catch { return ''; }
  }

  private async look(): Promise<void> {
    const { d, stopped } = this, all = await d.sessions(), now = this.now(), current = d.account();
    /* No account to be read just now: leave everything for the next look, or a stop read here would belong to none. */
    if (!current) return;
    /* Sessions stop seconds apart. A stop first read together with a new account happened before the change, so it counts under
       the old one and is told to continue. If it did come after, that `continue` meets the limit again and is then read right. */
    const under = this.lastAccount || current;
    if (current !== this.lastAccount) { if (this.lastAccount) this.changedAt = now; this.lastAccount = current; }
    for (const { sessionId: id, name } of all) {
      const text = this.appended(id);
      if (!text) continue;
      const s = afterAppended(text, stopped.has(id));
      if (s === 'movedOn') stopped.delete(id);
      else if (s) stopped.set(id, { hit: s, account: under, at: now, name, askedAt: 0, told: false });
    }
    const live = new Set(all.map((a) => a.sessionId));
    for (const m of [stopped, this.offsets]) for (const id of [...m.keys()]) if (!live.has(id)) m.delete(id);   // the session ended
    if (!stopped.size) return;
    const here = await d.inThisWindow(all);

    const ready = toResume(stopped, current, this.changedAt, now).filter((id) => here.has(id));
    if (ready.length) {
      const kind = this.kind(stopped.get(ready[0])!.hit);
      let n = 0;
      for (const id of ready) { if (d.resume(stopped.get(id)!.name)) n++; stopped.delete(id); }
      const mine = this.switchedAt > 0 && this.changedAt >= this.switchedAt - 1000;
      this.switchedAt = 0;
      d.log(`usage limit: the account changed${mine ? ' (switched here)' : ''}; ${n} of ${ready.length} stopped session(s) told to continue`);
      d.tell({ say: mine ? 'switched' : 'changed', kind, n });
    }

    /* A stop under the current account: one question for all of them, and again every few minutes while they stay stopped (a
       cooldown or a pause ends, another account's window rolls over). The operator is told once. */
    const waiting = [...stopped].filter(([id, s]) => here.has(id) && s.account === current && now - s.askedAt >= ASK_AGAIN_MS).map(([, s]) => s);
    if (!waiting.length) return;
    for (const s of waiting) s.askedAt = now;
    const notice = await this.decide(current, waiting[0].hit);
    if (!notice || waiting.every((s) => s.told)) return;
    for (const s of waiting) s.told = true;
    d.tell(notice);
  }

  private kind(h: LimitHit): 'fiveHour' | 'weekly' { return h.kind === 'weekly' ? 'weekly' : 'fiveHour'; }

  /** Ask the rule and act on it. What to tell the operator when nothing was switched, if anything. */
  private async decide(current: string, hit: LimitHit): Promise<LimitNotice | undefined> {
    const { d } = this, kind = this.kind(hit), rule = await d.rule();
    const r = limitDecision({ ...rule, current, lastSwap: lastSwapAt(d.swapLog()), now: Math.floor(this.now() / 1000) });
    if (d.account() !== current) return undefined;   // somebody switched while the framework answered: the next look resumes
    if (r.act === 'switch') {
      const at = this.now(), done = await d.switchTo(r.to);
      if (done.ok) { this.switchedAt = at; d.log('usage limit: a session hit its limit; switched to the next account'); return undefined; }
      d.log(`usage limit: ${done.busy ? 'another switch is in progress' : `the switch failed: ${done.message ?? ''}`}`);
      return done.busy ? undefined : { say: 'switchFailed', kind };
    }
    d.log(`usage limit: a session hit its limit; staying on this account (${r.why})`);
    if (r.why !== 'none') return undefined;
    return hit.resets ? { say: 'noAccount', kind, resets: hit.resets } : { say: 'noAccountNoReset', kind };
  }
}
