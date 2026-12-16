import * as vscode from 'vscode';
import { launchAios, launchSkill, launchInSession, askAios } from '../rituals/runner';
import { discoverAgents, iconForAgent } from '../agents/agents';
import { discoverCommands } from '../aios/commands';
import { discoverSkills } from '../capabilities/capabilities';
import { Routine, listRoutines, runRoutine, removeRoutine, addRoutineFlow } from './routines';
import { swallow } from '../log';
import { stateGet, stateSet } from '../state';
import { FreqTask, slug, migrateTask } from '@the-aios/surface-core/taskModel';
import { t } from '../i18n';
// Re-exported: routines.ts + extension.ts import these from here.
export { slug } from '@the-aios/surface-core/taskModel';
export type { FreqTask } from '@the-aios/surface-core/taskModel';

/**
 * Frequent tasks: intent-first launchers. The operator picks *what they want
 * done* (a verb) and Glass routes to the right AIOS mechanism (agent / command
 * / skill) without exposing which.
 *
 * The list is user-editable and persisted in the vault (`.glass/state.json` —
 * git-synced across machines). The built-ins below seed it; the operator can add
 * their own (picking a real agent/command/skill) and remove any — including defaults.
 */

export const FREQUENT_TASKS: FreqTask[] = [
  { id: 'email',       label: 'Draft an email',      kind: 'agent',   target: 'email-drafter',       hint: 'Wear the email-drafter agent — it interviews you for who + purpose' },
  { id: 'post',        label: 'Write a post',        kind: 'agent',   target: 'content-writer',      hint: 'Wear the content-writer agent (LinkedIn / X / Substack)' },
  { id: 'deck',        label: 'Create a deck',       kind: 'agent',   target: 'deck-builder',        hint: 'Wear the deck-builder agent' },
  { id: 'research',    label: 'Deep research',       kind: 'agent',   target: 'market-researcher',   hint: 'Wear the market-researcher agent for a deep dive' },
  { id: 'meeting',     label: 'Prep a meeting',      kind: 'agent',   target: 'meeting-prepper',     hint: 'Wear the meeting-prepper agent' },
  { id: 'clarity',     label: 'Get clarity',         kind: 'agent',   target: 'decision-journaler',  hint: 'Think a decision through with the decision-journaler' },
  { id: 'ingest',      label: 'Ingest something',    kind: 'command', target: 'ingest',              hint: 'Turn a URL / file / transcript into structured vault context (/aios:ingest)' },
  { id: 'infographic', label: 'Make an infographic', kind: 'skill',   target: 'infographic-builder', hint: 'Turn a doc or an /ingest reflection into a shareable infographic' },

  // ── "About me" — context-driven self-representation (reads declared / observed) ──
  // These are kind 'prompt': the instruction lives in `target` and self-elicits any
  // per-run specifics ("first ask me …"), so one click fires straight into them.
  {
    id: 'bio-event', label: 'Bio for an event', kind: 'prompt',
    hint: 'Draft an event bio from your AIOS context (you pick declared / observed / both)',
    target: "Write a speaker/attendee bio from my AIOS context. First ask me TWO things: (1) the event + audience, and (2) whether to draw on my DECLARED context, my OBSERVED context, or BOTH — then read the matching files under `vault/00 - notes/context/declared/` and/or `vault/00 - notes/context/observed/`. Tailor tone and length to that audience. Give me a short (~50 words) and a medium (~120 words) version inline, ready to copy."
  },
  {
    id: 'infographic-me', label: 'Infographic about me', kind: 'prompt',
    hint: 'A one-page visual of who you are, from your context (declared / observed / both)',
    target: "Build an infographic about me. First ask whether to use my DECLARED context, my OBSERVED context, or BOTH; read the matching files under `vault/00 - notes/context/declared/` and/or `observed/`. Then use the infographic-builder skill to produce a clean one-page visual — who I am, what I do, how I work, what I value. Save it to `vault/03 - export/infographics/`."
  },
  {
    id: 'infographic-become', label: 'Who I have become', kind: 'prompt',
    hint: 'Contrast declared vs observed — your growth story, visualized',
    target: "Build an infographic contrasting who I SAY I am (declared context) with who I've SHOWN I am (observed context) — the gap and the growth. Read both `vault/00 - notes/context/declared/` and `vault/00 - notes/context/observed/` (especially growth.md, patterns.md, profile.md). Surface the meaningful deltas — what's reinforced, what's shifted, what's emerging — and use the infographic-builder skill to render a 'declared → observed' before/after one-pager. Honest, not flattering. Save to `vault/03 - export/infographics/`."
  },
  {
    id: 'who-for-audience', label: 'Who I am, for an audience', kind: 'prompt',
    hint: 'Summarize your identity (observed context) tailored to a specific audience',
    target: "Describe who I am for a specific audience, drawing on my OBSERVED context (what Claude has actually learned about me — profile.md, patterns.md, growth.md, business.md), not just what I've declared. First ask me which audience (e.g. a new enterprise client, an investor, my team), then read those files. Be specific and honest, framed for what THIS audience cares about. Keep it tight."
  },
  {
    id: 'elevator-pitch', label: 'Elevator pitch about me', kind: 'prompt',
    hint: 'A punchy one-liner + short version for a given context',
    target: "Write a tight elevator pitch about me — one punchy sentence plus an optional 2-3 sentence version. First ask me TWO things: (1) the context (e.g. a cold intro, a panel, a pitch meeting), and (2) whether to use my DECLARED context, OBSERVED context, or BOTH — then read the matching files under `vault/00 - notes/context/`. Specific and confident, not generic."
  },
  {
    id: 'whats-changed', label: "What's changed about me lately", kind: 'prompt',
    hint: 'Your evolution from observed context, over a period',
    target: "Summarize what's genuinely changed or evolved about me over a period, drawing on my OBSERVED context — growth.md, session-insights.md, patterns.md, profile.md. First ask me which period (e.g. this quarter, the last month), then read those files. Surface the real deltas: new patterns, shifts, what got reinforced, what I started avoiding — with the evidence/dates. Honest and growth-minded."
  },
  {
    id: 'podcast-intro', label: 'Intro for a podcast / interview', kind: 'prompt',
    hint: 'A conversational, spoken-style self-intro from your context',
    target: "Draft a conversational, spoken-style intro of me for a show — something a host could read or I could say aloud. First ask me TWO things: (1) the show + angle (e.g. a startups podcast, founder-journey angle), and (2) whether to use my DECLARED, OBSERVED, or BOTH context — then read the matching files. Natural and warm, not a résumé. Give a ~20-second and a ~40-second version."
  },
  {
    id: 'values', label: 'My values & non-negotiables', kind: 'prompt',
    hint: 'A reference card distilled from your context',
    target: "Distill my core values and non-negotiables into a tight reference card. Read BOTH my declared context (about_me, working_style, role-expectations) and observed context (profile, patterns, growth) under `vault/00 - notes/context/`. Separate clearly: values (what I care about) vs non-negotiables (lines I won't cross), and cite where each comes from. Keep it scannable."
  },
];

const STORE_KEY = 'aios.frequentTasks.v1';
const STORE_REMOVED = 'aios.frequentTasks.removed.v1';



function getTasks(): FreqTask[] {
  // The operator's list (custom + kept defaults), then APPEND any built-in
  // default that's new (not in their list) and that they haven't removed — so
  // pre-bundled tasks we ship later show up without clobbering customizations.
  const saved = stateGet<FreqTask[]>(STORE_KEY);
  const removed = new Set(stateGet<string[]>(STORE_REMOVED) || []);
  const base = saved === undefined ? [] : saved.map(migrateTask);
  const have = new Set(base.map((t) => t.id));
  for (const def of FREQUENT_TASKS) {
    if (!have.has(def.id) && !removed.has(def.id)) base.push(def);
  }
  return base;
}

/** How many frequent tasks are configured (kept defaults + customizations) — for the Home badge. */
export function frequentTaskCount(): number {
  return getTasks().length;
}

/** The live task list (custom + kept defaults) — consumed by routines + the palette. */
export function listFrequentTasks(): FreqTask[] {
  return getTasks();
}

async function saveTasks(list: FreqTask[]): Promise<void> {
  await stateSet(STORE_KEY, list);
}

/** Record a removed default so the merge in getTasks() won't re-add it. */
async function markRemoved(id: string): Promise<void> {
  if (!FREQUENT_TASKS.some((d) => d.id === id)) return; // only defaults need this
  const removed = new Set(stateGet<string[]>(STORE_REMOVED) || []);
  removed.add(id);
  await stateSet(STORE_REMOVED, Array.from(removed));
}

/** Launch a task by id (looked up in the live, possibly-customized list). */
export async function runFrequentTask(id: string): Promise<void> {
  const t = getTasks().find((x) => x.id === id);
  if (t) return runTask(t);
}

async function runTask(t: FreqTask): Promise<void> {
  // One click shoots — no run-time question. The optional `assignment` (a fixed
  // task) is SENT; blank → launch bare (the agent self-interviews, the
  // command/skill guides). Legacy tasks kept the text in `prompt`; honor it as the
  // assignment so older agent/command/skill tasks fire what was typed.
  const a = (t.assignment ?? (t as { prompt?: string }).prompt)?.trim() || undefined;

  // All kinds run IN-SESSION via runInSession — honoring Terminal Control
  // (ask/active) + live-Claude detection, like "Load a skill". Agents "wear a hat"
  // via /aios:agent (no spawn) — the assignment becomes the hat's first task.
  if (t.kind === 'command') await launchAios(t.target, a);
  else if (t.kind === 'skill') await launchSkill(t.target, a);
  else if (t.kind === 'prompt') await launchInSession(t.target, { name: slug(t.label), icon: 'comment-discussion', color: 'terminal.ansiBlue' });
  else {
    const ag = discoverAgents().find((x) => x.name === t.target);
    await launchAios('agent', t.target + (a ? ` — ${a}` : ''), { name: t.target, icon: iconForAgent(ag ?? { name: t.target }), color: 'terminal.ansiCyan' });
  }
}

type MenuItem = vscode.QuickPickItem & { task?: FreqTask; routine?: Routine; add?: boolean; addRoutine?: boolean; createNew?: boolean; ask?: boolean };

/** Open the Quick menu: routines (due-first) + tasks — pick to run, trash to remove, add either. */
export async function openFrequentMenu(): Promise<void> {
  const qp = vscode.window.createQuickPick<MenuItem>();
  qp.title = t('Frequent tasks & routines');
  qp.placeholder = t('Pick to run — trash to remove, or add your own');
  const removeBtn: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('trash'), tooltip: t('Remove') };

  const refresh = () => {
    const items: MenuItem[] = [];
    // Routines first — bundled tasks, one click runs the whole sequence.
    const routines = listRoutines();
    if (routines.length) {
      items.push({ label: t('Routines'), kind: vscode.QuickPickItemKind.Separator });
      for (const r of routines) {
        const n = r.taskIds.length;
        items.push({
          label: '$(run-all) ' + r.label,
          description: `${n} ${n === 1 ? t('task') : t('tasks')} ${t('in one click')}`,
          routine: r,
          buttons: [removeBtn],
        });
      }
      items.push({ label: t('Tasks'), kind: vscode.QuickPickItemKind.Separator });
    }
    items.push(...getTasks().map((ft) => ({ label: ft.label, description: ft.hint, task: ft, buttons: [removeBtn] })));
    items.push({ label: '', kind: vscode.QuickPickItemKind.Separator });
    items.push({ label: '$(add) ' + t('Add a frequent task'), add: true });
    items.push({ label: '$(add) ' + t('Add a routine'), addRoutine: true });
    // Type-to-act: while there's a query, offer one-Enter create / ask fallbacks
    // (alwaysShow → survive the filter, so an unmatched search isn't a dead end).
    // Stable labels — no echoed value — so refresh() can run on the empty↔typed
    // TOGGLE only, never per keystroke (per-keystroke qp.items churn resets the
    // highlighted row + flickers the filter — the glitch).
    if (qp.value.trim()) {
      items.push({ label: '$(add) ' + t('Create a task from what you typed'), alwaysShow: true, createNew: true });
      items.push({ label: '$(sparkle) ' + t('Ask AIOS with what you typed'), description: t('Claude matches your ask to the right context & tools and runs it'), alwaysShow: true, ask: true });
    }
    qp.items = items;
  };
  refresh();
  let hasQuery = false;
  qp.onDidChangeValue((v) => {
    const now = v.trim().length > 0;
    if (now === hasQuery) return; // only rebuild on the empty↔typed toggle
    hasQuery = now;
    refresh();
  });

  qp.onDidTriggerItemButton(async (e) => {
    if (e.item.routine) {
      await removeRoutine(e.item.routine.id);
      refresh();
      return;
    }
    const t = e.item.task;
    if (!t) return;
    await saveTasks(getTasks().filter((x) => x.id !== t.id));
    await markRemoved(t.id); // a removed default stays removed (won't re-merge)
    refresh();
  });

  // CAPTURE the choice on accept, DISPATCH from onDidHide — launching a follow-up
  // QuickPick/InputBox (the "Run in…" terminal picker, add-task flow, …) from
  // inside onDidAccept races this picker's async hide/dispose, and the focus churn
  // instantly dismisses that next UI → picks silently did nothing.
  let action: (() => Promise<void> | void) | undefined;
  qp.onDidAccept(() => {
    const sel = qp.selectedItems[0];
    if (!sel) return;
    const typed = qp.value.trim(); // read the live query before hiding
    if (sel.add) action = () => addFrequentTask();
    else if (sel.createNew) action = () => addFrequentTask(typed || undefined);
    else if (sel.ask) action = () => { if (typed) askAios(typed); };
    else if (sel.addRoutine) action = async () => { await addRoutineFlow(); await openFrequentMenu(); };
    else if (sel.routine) { const id = sel.routine.id; action = () => runRoutine(id); }
    else if (sel.task) { const t = sel.task; action = () => runTask(t); }
    qp.hide();
  });

  qp.onDidHide(() => { qp.dispose(); if (action) void Promise.resolve(action()).catch((e) => swallow('quick-menu dispatch', e)); });
  qp.show();
}

/** Add a custom frequent task — pick a real agent / command / skill as its target.
 *  `prefill` seeds the label (type-to-create from the Quick menu) — still editable. */
async function addFrequentTask(prefill?: string): Promise<void> {
  const label = await vscode.window.showInputBox({
    title: t('Add a frequent task'),
    prompt: t('Button label'),
    placeHolder: t('e.g. Summarize a PDF'),
    value: prefill,
    ignoreFocusOut: true,
  });
  if (!label?.trim()) return;

  const kindPick = await vscode.window.showQuickPick(
    [
      { label: '$(person) ' + t('Agent'), mech: 'agent' as const, detail: t("Wear an AIOS agent's hat") },
      { label: '$(terminal) ' + t('Command'), mech: 'command' as const, detail: t('Run an /aios: command') },
      { label: '$(sparkle) ' + t('Skill'), mech: 'skill' as const, detail: t('Load a skill') },
      { label: '$(comment) ' + t('None — just a prompt'), mech: 'prompt' as const, detail: t('A free-form instruction sent to Claude') },
    ],
    { title: t('Add a frequent task — what runs it?'), placeHolder: t('Pick a mechanism') }
  );
  if (!kindPick) return;
  const kind = kindPick.mech;

  // "None" → skip the target picker; write the instruction directly.
  if (kind === 'prompt') {
    const instr = await vscode.window.showInputBox({
      title: label.trim(),
      prompt: t('What should Claude do when you click this?'),
      placeHolder: t("e.g. Summarize today's Slack and list my action items"),
      ignoreFocusOut: true,
    });
    if (!instr?.trim()) return;
    const list = getTasks();
    list.push({ id: `u-${slug(label)}-${list.length}`, label: label.trim(), kind: 'prompt', target: instr.trim(), hint: instr.trim().slice(0, 70) });
    await saveTasks(list);
    await openFrequentMenu();
    return;
  }

  let target: string | undefined;
  if (kind === 'agent') {
    target = (await vscode.window.showQuickPick(
      discoverAgents().map((a) => ({ label: a.name, description: a.group, detail: a.description })),
      { title: t('Which agent?'), placeHolder: t('Pick an agent'), matchOnDetail: true }
    ))?.label;
  } else if (kind === 'command') {
    target = (await vscode.window.showQuickPick(
      discoverCommands().map((c) => ({ label: c.name, description: c.description })),
      { title: t('Which command?'), placeHolder: t('Pick a command'), matchOnDescription: true }
    ))?.label;
  } else {
    target = (await vscode.window.showQuickPick(
      discoverSkills().map((s) => ({ label: s.name, description: s.description })),
      { title: t('Which skill?'), placeHolder: t('Pick a skill'), matchOnDescription: true }
    ))?.label;
  }
  if (!target) return;

  const assignment = await vscode.window.showInputBox({
    title: label.trim(),
    prompt: t('Optional — a fixed task to send every run (blank = one click launches it bare)'),
    placeHolder: t('e.g. Review the open PRs and recommend take / adapt / decline'),
    ignoreFocusOut: true,
  });
  if (assignment === undefined) return; // cancelled
  const asg = assignment.trim() || undefined;

  const list = getTasks();
  const id = `u-${slug(label)}-${list.length}`;
  const hint = asg ? `${kind}: ${target} · ${asg.slice(0, 44)}${asg.length > 44 ? '…' : ''}` : `${kind}: ${target}`;
  list.push({ id, label: label.trim(), kind, target, hint, assignment: asg });
  await saveTasks(list);

  await openFrequentMenu(); // reopen so the new task is visible
}
