#!/usr/bin/env node
/**
 * Webview smoke test — boots the REAL panel (media/home.{html,css,js}) in
 * headless Chrome and fails on any uncaught script error.
 *
 * Why this exists: the panel's JS is invisible to tsc (it ships as plain files,
 * and historically lived inside a template literal) — a boot-killing bug (e.g.
 * the 2026-06-05 TDZ crash) compiles green and renders a dead panel. This is
 * the gate for that whole bug class: if home.js throws during load, CI goes red.
 *
 * No dependencies: stubs acquireVsCodeApi, assembles a harness in a temp dir,
 * runs `chrome --headless --dump-dom`, and asserts the PASS marker in <title>.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const media = join(root, 'media');

// ── settings-parity guard ──────────────────────────────────────────────────
// The recurring mistake: a setting added to package.json shows up in VS Code's
// NATIVE settings UI but is invisible in Glass's OWN cog menu — where operators
// actually look. This fails the smoke run when an everyday `aiosGlass.*` setting
// isn't reachable from the cog (a `config.ts` getter/setter the cog uses, or a
// direct reference in `configMenu.ts`). Low-level settings that are set another
// way live in COG_EXEMPT — adding one there is a DELIBERATE choice, not a silent
// skip. (Runs regardless of Chrome, so it gates even where the panel boot can't.)
function checkSettingsParity() {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const conf = pkg.contributes && pkg.contributes.configuration;
  const props = Array.isArray(conf)
    ? Object.assign({}, ...conf.map((c) => c.properties || {}))
    : (conf && conf.properties) || {};
  const keys = Object.keys(props).filter((k) => k.startsWith('aiosGlass.')).map((k) => k.slice('aiosGlass.'.length));
  const COG_EXEMPT = new Set(['frameworkPath', 'claudeCommand']); // set via a dedicated command / low-level override — not everyday cog toggles
  const cfg = readFileSync(join(root, 'src/home/config.ts'), 'utf8');
  const cog = readFileSync(join(root, 'src/home/configMenu.ts'), 'utf8');
  const surfaced = (k) => [`'${k}'`, `"${k}"`].some((q) => cfg.includes(q) || cog.includes(q));
  const missing = keys.filter((k) => !surfaced(k) && !COG_EXEMPT.has(k));
  if (missing.length) {
    console.error('smoke: SETTINGS PARITY FAILED — these aiosGlass.* settings are in package.json but NOT reachable from the Glass cog:');
    for (const m of missing) { console.error('  · aiosGlass.' + m); }
    console.error("  (They appear in VS Code's native settings UI but not in Glass's cog, where operators look.)");
    console.error('  Fix: surface each in src/home/configMenu.ts (a cog item + a handler case), or add it to COG_EXEMPT here with a reason.');
    return false;
  }
  console.log(`smoke: settings parity ✓ — ${keys.length} aiosGlass.* settings all reachable from the cog (or explicitly exempt)`);
  return true;
}
if (!checkSettingsParity()) { process.exit(1); }

// ── delivery-robustness guard ────────────────────────────────────────────────
// Two hardening invariants for the spawn-inbox command bus, each a shipped-0.4.2
// bug fixed in 0.4.3, locked here against a silent refactor regression:
//  A) findAgentTerminal must resolve the target pid from the session registry
//     (listRunningAgents) when the caller passes none — otherwise `send`/`kill`
//     to a RESUMED session fall through to a terminal-TAB name match, which never
//     matches a terminal Glass didn't create (a UI rename doesn't reach the API
//     name), and the message/kill is silently dropped.
//  B) launchSpawn must hand a multi-line / large task off via a temp file instead
//     of TYPING it into the terminal (runNew → sendText) — a multi-line task typed
//     as a burst of Enter-presses floods and crashes the integrated terminal.
function checkDeliveryRobustness() {
  const src = readFileSync(join(root, 'src/rituals/runner.ts'), 'utf8');
  const body = (name) => {
    const m = src.match(new RegExp(`(?:export )?(?:async )?function ${name}\\b`));
    if (!m) return '';
    const rest = src.slice(m.index + m[0].length);
    const next = rest.search(/\n(?:export )?(?:async )?function \w/);
    return next === -1 ? rest : rest.slice(0, next);
  };
  const fails = [];
  const find = body('findAgentTerminal');
  if (!find || !/!pid/.test(find) || !/listRunningAgents\s*\(/.test(find)) {
    fails.push('findAgentTerminal must resolve pid from listRunningAgents() when none is passed — else send/kill to a RESUMED session silently drops (tab-name match only finds Glass-created terminals).');
  }
  const spawn = body('launchSpawn');
  /* 0.5.12: the hand-off file is a PRIVATE run file in ~/.aios/run; 0.5.13: in its own folder (writeHandoffFile),
     not os.tmpdir() — on Linux that is the shared /tmp, where another user can plant the task. The
     invariant is the hand-off itself, through the private writer, gated on core/busPayload's
     hasControlChar (any control character, CR and LF among them). */
  if (!spawn || !/writeHandoffFile\(/.test(spawn) || /tmpdir\s*\(/.test(spawn) || !spawn.includes('hasControlChar(taskText)')) {
    fails.push('launchSpawn must hand a multi-line/large task off via a PRIVATE run file (writeHandoffFile(…): its own 0700 folder under ~/.aios/run), never os.tmpdir(); gated on hasControlChar(taskText)) instead of typing it — a multi-line task typed via sendText crashes the integrated terminal.');
  }
  /* Bus delivery — three invariants that each cost a real lost message today. All three are
     "the code looks fine and loses data quietly", so each is guarded by source rather than
     trusted to review. */
  const runner = src;   // this guard's `src` is already runner.ts
  const ext = readFileSync(join(root, 'src/extension.ts'), 'utf8');
  if (!/needsPointer\(/.test(runner) || !/pointerText\(/.test(runner)) {
    fails.push('sendToSession must spill an over-limit prompt to a payload file and type a POINTER — a 2.6KB send was silently cut at byte 2043 and the lost tail carried a "do NOT push" instruction.');
  }
  if (/\.slice\(0,\s*2000\)/.test(runner)) {
    fails.push('a .slice() on task text is truncate-and-report-success — the exact failure this bus keeps producing. Refuse and say so instead of shortening someone\'s instructions.');
  }
  /* Verification must reason about the text ACTUALLY SENT. The spill first lived downstream of
     the needle, so Glass verified against the long prompt while typing a pointer: the marker
     could never appear, every cycle scored a miss, and one message was delivered THREE times
     before the cap stopped it — then reported undelivered. Found in a dev host with unit tests
     and this smoke both green, which is why it is now pinned here. */
  if (/safeNeedle\(prompt\)/.test(ext) || /sendToSession\(name, prompt/.test(ext)) {
    fails.push('deliverSend must spill BEFORE computing its needle and send the spilled text — verifying against the raw prompt while typing a pointer makes verification impossible and causes repeat delivery.');
  }
  /* Bracketed paste: text + Enter in ONE sendText arrives as one paste and the Enter is
     literal, so the message lands in the composer and never sends. Observed live. */
  if (!/sendText\(payload\.text, false\)/.test(runner) || !/sendText\('', true\)/.test(runner)) {
    fails.push('sendToSession must submit as TWO writes — text without a newline, then Enter after a beat. One write is swallowed by bracketed paste and the message sits unsent in the composer.');
  }
  if (!/decideAfterVerifyMiss\(/.test(ext)) {
    fails.push('the send path must delegate the after-a-miss decision to core/sendQueue — re-deriving it here is how BOTH surfaces independently conflated "no sibling left to try" with "undeliverable" and retired a live message in 20 seconds.');
  }
  if (!/DEAD LETTER/.test(ext)) {
    fails.push('.undelivered files must be READ and surfaced — retirement stops contention, it never delivers anything, and an unread dead letter is indistinguishable from a success to the sender.');
  }
  if (fails.length) {
    console.error('smoke: DELIVERY ROBUSTNESS FAILED — the spawn-inbox command bus lost a hardening invariant:');
    for (const f of fails) { console.error('  · ' + f); }
    return false;
  }
  console.log('smoke: delivery robustness ✓ — pid resolution · temp-file handoff · pointer spill · shared miss-decision · dead letters read');
  return true;
}

// ── self-documenting-inbox guard ─────────────────────────────────────────────
// Glass writes ~/.aios/spawn-inbox/README.md on every activation, with the text from
// @the-aios/surface-core/inboxReadme (the same body the AIOS App writes), so the doc
// cannot drift from the handler. If a refactor drops that write, every agent session goes
// back to reverse-engineering the schema out of extension.ts (and mis-addressing sessions
// via pgrep / tab names). This fails the run if the write disappears.
function checkInboxSelfDoc() {
  const src = readFileSync(join(root, 'src/extension.ts'), 'utf8');
  const ok = src.includes("'README.md'") && /writeFileSync\(\s*readmePath/.test(src)
    && /import\s*\{[^}]*\bbuildInboxReadme\b[^}]*\}\s*from\s*'@the-aios\/surface-core\/inboxReadme'/.test(src)
    && /buildInboxReadme\(\s*\{\s*surface:\s*'glass'/.test(src);
  if (!ok) {
    console.error('smoke: INBOX SELF-DOC FAILED — extension.ts no longer writes ~/.aios/spawn-inbox/README.md');
    console.error('  from @the-aios/surface-core/inboxReadme (buildInboxReadme({ surface: \'glass\', … })).');
    console.error('  Fix: restore the README composition + writeFileSync(readmePath, …) beside the inbox mkdirSync.');
    return false;
  }
  // ── Interop with the AIOS App (the other spawn-inbox fulfiller) ──
  // shouldWrite() on both sides decides whether to defer to the other's doc or replace it,
  // and it matches IDENTITY and CONTRACT independently (so layout is free to change, but
  // these substrings are a cross-repo contract):
  //   · /written by aios glass/i      → identity: "this doc is Glass's, defer to it"
  //   · `aios-spawn-inbox: contract N` → staleness: an older N is replaced whoever wrote it
  // Check the text the package actually builds for Glass, not source strings: a regex over a
  // file whose comments quote both substrings passes even when the real doc has lost them.
  let doc;
  let firstRunWrites;
  try {
    const core = createRequire(join(root, 'package.json'))('@the-aios/surface-core/inboxReadme');
    const w = { surface: 'glass', version: '0.0.0-smoke', claudeDir: '~/.claude' };
    doc = core.buildInboxReadme(w);
    firstRunWrites = core.shouldWrite(undefined, doc, w) === true;
  } catch (e) {
    console.error('smoke: INBOX SELF-DOC FAILED — @the-aios/surface-core/inboxReadme did not load: ' + (e && e.message));
    return false;
  }
  // shouldWrite reads both from the trailer, the doc's last line; the body's own "Written by"
  // line does not count, so match the trailer alone.
  const trailer = doc.trimEnd().split('\n').pop();
  const interop = [
    ['title "spawn-inbox — the command bus"', doc.includes('spawn-inbox — the command bus')],
    ['identity phrase "written by AIOS Glass" in the trailer', /written by aios glass/i.test(trailer)],
    ['contract substring "aios-spawn-inbox: contract N" in the trailer', /^<!-- aios-spawn-inbox: contract \d+ /i.test(trailer)],
    ['a first run writes the file (shouldWrite with no README)', firstRunWrites],
  ].filter(([, present]) => !present);
  if (interop.length) {
    console.error('smoke: INBOX INTEROP FAILED — the README Glass writes lost something the AIOS App matches on:');
    for (const [what] of interop) { console.error('  · missing ' + what); }
    console.error('  These are a cross-repo contract (@the-aios/surface-core/inboxReadme, shouldWrite).');
    console.error('  Layout/punctuation may change freely; these substrings may NOT — and a change on');
    console.error('  either side must be announced to the other before shipping.');
    return false;
  }
  console.log('smoke: inbox self-doc ✓ — Glass writes the shared README + keeps the App-interop substrings');
  return true;
}
if (!checkDeliveryRobustness()) { process.exit(1); }
if (!checkInboxSelfDoc()) { process.exit(1); }

// ── locate Chrome: env override → CI linux → macOS app bundles ──
const candidates = [
  process.env.CHROME_PATH,
  'google-chrome', // GitHub ubuntu runners
  'chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
].filter(Boolean);
let chrome;
for (const c of candidates) {
  try { execFileSync(c.includes('/') ? c : 'which', c.includes('/') ? ['--version'] : [c], { stdio: 'pipe' }); chrome = c; break; } catch { /* next */ }
}
if (!chrome) { console.error('smoke: no Chrome/Chromium found (set CHROME_PATH)'); process.exit(2); }

// ── assemble the harness: real html/css/js + a vscode-api stub + error trap ──
// Everything is INLINED into one document: file:// treats external file scripts
// as cross-origin and MUTES their errors (window.onerror never fires — verified:
// an injected TDZ crash sailed through the external-script variant of this
// harness). Same-document scripts always report. Every Glass webview panel
// (home, files, …) is booted the same way — add a panel name to PANELS and its
// boot is gated too.
const PANELS = ['home', 'files'];
const trap = `<script>
  window.__smokeErrors = [];
  window.onerror = (msg, src, line, col) => { window.__smokeErrors.push(msg + ' @' + line + ':' + col); return false; };
  window.acquireVsCodeApi = () => ({ postMessage(){}, getState(){ return undefined; }, setState(){} });
  window.addEventListener('load', () => {
    document.title = window.__smokeErrors.length
      ? 'SMOKE_FAIL ' + window.__smokeErrors.join(' | ')
      : 'SMOKE_PASS';
  });
</script>`;

function bootPanel(name) {
  const dir = mkdtempSync(join(tmpdir(), 'glass-smoke-'));
  const css = readFileSync(join(media, name + '.css'), 'utf8');
  const js = readFileSync(join(media, name + '.js'), 'utf8');
  if (js.includes('</script')) { console.error(`smoke: ${name}.js contains </script — fix before inlining`); process.exit(2); }
  let html = readFileSync(join(media, name + '.html'), 'utf8')
    .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '') // testing boot, not CSP
    .replace(/{{NONCE}}/g, 'smoke')
    .replace(/{{CSP}}/g, '')
    .replace(/<link rel="stylesheet"[^>]*{{FONTS_URI}}[^>]*\/>/, '')
    .replace(/{{NLS}}/g, '') // no i18n catalog in smoke → home.js falls back to the English baked into the HTML
    .replace(/<link rel="stylesheet"[^>]*{{CSS_URI}}[^>]*\/>/, '<style>' + css.replace(/\$/g, '$$$$') + '</style>')
    .replace(/<script[^>]*{{JS_URI}}[^>]*><\/script>/, () => '<script>' + js + '</script>');
  // trap must run BEFORE the inlined panel script — top of <head>
  html = html.replace('<head>', '<head>\n' + trap);
  writeFileSync(join(dir, name + '.html'), html);

  let dom = '';
  try {
    dom = execFileSync(chrome, [
      '--headless', '--disable-gpu', '--no-sandbox', '--virtual-time-budget=2000',
      '--dump-dom', 'file://' + join(dir, name + '.html'),
    ], { encoding: 'utf8', timeout: 60000 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  // Read the verdict from <title> ONLY — the dumped DOM also contains the trap
  // script's own source, so a whole-document `includes('SMOKE_PASS')` always
  // matches its own literal and can never fail (caught by the negative test).
  const title = (dom.match(/<title>([^<]*)<\/title>/) || [])[1] || '';
  if (title.trim() === 'SMOKE_PASS') { console.log(`smoke: ${name} panel boots clean ✓`); return true; }
  console.error(`smoke: ${name.toUpperCase()} PANEL FAILED TO BOOT`);
  console.error(title ? title : '(no verdict in <title> — page may not have loaded at all)');
  return false;
}

const ok = PANELS.map(bootPanel).every(Boolean);
process.exit(ok ? 0 : 1);
