/**
 * aios-glass#62: the dialect of a Windows terminal, and the words PowerShell would split on their way
 * to a native program. The two LIVE tests bind the lines Glass types in a real shell: Git Bash (and
 * bash anywhere), and the PowerShell CI hands in as AIOS_PWSH (pwsh 7 and Windows PowerShell 5.1),
 * against `node.exe` and against an npm-style `.cmd` shim, the two shapes `claude` takes on Windows.
 */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { quoteFor, splitsAsNativeArg, typedShellFor } from '../core/spawnShell';
import { addDirFlag, wrapperStartupFiles } from '../bus/wrapperCaps';
import { askCmd } from '../bus/launchCmd';
import { claudeDirForDocs } from '../agents/claudeDir';
import { glassTerminalShell, pathInsertion, shellProgram } from '../core/terminalShell';

const GIT_BASH = 'C:\\Program Files\\Git\\bin\\bash.exe';

test('a Windows terminal whose shell is Git Bash speaks POSIX; PowerShell and an unknown shell stay PowerShell', () => {
  assert.equal(typedShellFor('win32', GIT_BASH), 'posix');
  assert.equal(typedShellFor('win32', 'C:\\Program Files\\Git\\usr\\bin\\bash.exe'), 'posix');
  assert.equal(typedShellFor('win32', 'C:/msys64/usr/bin/zsh.EXE'), 'posix');
  for (const ps of [undefined, '', 'C:\\Program Files\\PowerShell\\7\\pwsh.exe', 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', 'C:\\Windows\\System32\\cmd.exe']) {
    assert.equal(typedShellFor('win32', ps), 'powershell', String(ps));
  }
  for (const sh of [undefined, '/bin/zsh', '/bin/bash', 'pwsh']) assert.equal(typedShellFor('darwin', sh), 'posix', `darwin ${sh}`);
  assert.equal(typedShellFor('linux'), 'posix');
});

test('PowerShell would split a word holding a double quote, or ending in a backslash; POSIX never', () => {
  for (const s of ['say "hi"', '"', 'C:\\run dir\\']) assert.equal(splitsAsNativeArg(s, 'powershell'), true, s);
  for (const s of ['don\'t', 'don’t', '“quoted”', 'C:\\run dir\\file.md', '']) assert.equal(splitsAsNativeArg(s, 'powershell'), false, s);
  for (const s of ['say "hi"', 'C:\\run dir\\']) assert.equal(splitsAsNativeArg(s, 'posix'), false, s);
});

test('the wrapper is looked for where the terminal\'s shell keeps it: Git Bash reads ~/.bashrc, PowerShell its profiles', () => {
  const home = 'C:\\Users\\op';
  assert.deepEqual(wrapperStartupFiles('win32', home, {}, GIT_BASH), ['C:\\Users\\op\\.bashrc']);
  assert.match(wrapperStartupFiles('win32', home, {})[0], /Microsoft\.PowerShell_profile\.ps1$/, 'no shell named: PowerShell, as before');
  assert.match(wrapperStartupFiles('win32', home, {}, 'C:\\Program Files\\PowerShell\\7\\pwsh.exe')[0], /Microsoft\.PowerShell_profile\.ps1$/);
  assert.deepEqual(wrapperStartupFiles('darwin', '/Users/op', { SHELL: '/bin/bash' }, '/bin/zsh'), ['/Users/op/.bashrc'], 'macOS keeps the installer\'s rule ($SHELL)');
  /* A Git Bash wrapper that takes --add-dir is granted in POSIX spelling. */
  const bashBlock = '# ==== claude-spawn-wrappers (v2)\nspawn() {\n  case "$1" in\n    --add-dir) shift ;;\n  esac\n}\n# ==== END claude-spawn-wrappers\n';
  const read = (f: string) => (f.endsWith('.bashrc') ? bashBlock : undefined);
  assert.equal(addDirFlag('C:\\run', 'win32', home, {}, read, GIT_BASH), "--add-dir 'C:\\run' ");
  assert.equal(addDirFlag('C:\\run', 'win32', home, {}, read), '', 'read as PowerShell, the bash block is not there');
});

test('the Ask AIOS line and the README paths', () => {
  assert.equal(askCmd('claude', 'ask-x', 'don\'t', undefined, 'powershell'), "claude --name 'ask-x' 'don''t'");
  assert.equal(askCmd('claude', 'ask-x', 'don\'t', undefined, 'posix'), "claude --name 'ask-x' 'don'\\''t'");
  assert.match(askCmd('claude', 'ask-x', 'Read /r/aios-ask-task-x.md and follow the instructions inside.', '/r/aios-ask-task-x.md', 'posix'), /^claude --add-dir '\/r' --name 'ask-x' 'Read /);
  const runner = fs.readFileSync('src/rituals/runner.ts', 'utf8');
  assert.match(runner, /run it: \\u201c\$\{t\}\\u201d\. /, 'the intent sits in typographic quotes, never ASCII ones');
  assert.match(runner, /if \(hasControlChar\(prompt\) \|\| splitsAsNativeArg\(prompt, shell\)\) \{\n\s*try \{ taskFile = writeHandoffFile\(`aios-ask-task-\$\{name\}\.md`, prompt\);/);
  assert.equal(claudeDirForDocs({}), '~/.claude');
  assert.equal(claudeDirForDocs({ CLAUDE_CONFIG_DIR: 'C:\\Users\\op\\claude-b\\' }), 'C:/Users/op/claude-b');
  assert.equal(claudeDirForDocs({ CLAUDE_CONFIG_DIR: '/home/op/.claude-b' }), '/home/op/.claude-b');
  const ext = fs.readFileSync('src/extension.ts', 'utf8');
  const readme = ext.slice(ext.indexOf('    const readme = ['), ext.indexOf("].join('\\n');", ext.indexOf('    const readme = [')));
  assert.doesNotMatch(readme, /~\/\.claude\/(sessions|projects)/, 'the README names the folder Claude Code really uses');
  assert.equal((readme.match(/\$\{cc\}\/(sessions|projects)/g) || []).length, 3);
  assert.match(fs.readFileSync('src/home/configMenu.ts', 'utf8'), /t\('Default model — writes \{file\}'\)\.replace\('\{file\}', `\$\{claudeDirForDocs\(\)\}\/settings\.json`\)/);
});

test('a Command Prompt default opens Windows PowerShell, and the line is spelled for it (the review\'s case)', () => {
  const env = { SystemRoot: 'C:\\Windows' };
  const none = () => false;
  const ps = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
  assert.deepEqual(glassTerminalShell('win32', 'C:\\Windows\\System32\\cmd.exe', env, none), { shellPath: ps, pinned: ps, dialect: 'powershell' });
  for (const odd of [undefined, '', 'C:\\tools\\nu.exe', 'C:\\Windows\\System32\\wsl.exe']) {
    assert.deepEqual(glassTerminalShell('win32', odd, env, none), { shellPath: ps, pinned: ps, dialect: 'powershell' }, String(odd));
  }
  /* A default Glass can speak is kept (the profile keeps its own arguments), and named the dialect. */
  assert.deepEqual(glassTerminalShell('win32', GIT_BASH, env, none), { shellPath: GIT_BASH, dialect: 'posix' });
  const pwsh7 = 'C:\\Program Files\\PowerShell\\7\\pwsh.exe';
  assert.deepEqual(glassTerminalShell('win32', pwsh7, env, none), { shellPath: pwsh7, dialect: 'powershell' });
  /* macOS and Linux: a shell outside bash/sh/zsh/dash (fish, nu, pwsh) is replaced by zsh, else bash. */
  assert.deepEqual(glassTerminalShell('darwin', '/bin/zsh', {}, none), { shellPath: '/bin/zsh', dialect: 'posix' });
  assert.deepEqual(glassTerminalShell('darwin', '/opt/homebrew/bin/fish', {}, (p) => p === '/bin/zsh'), { shellPath: '/bin/zsh', pinned: '/bin/zsh', dialect: 'posix' });
  assert.deepEqual(glassTerminalShell('linux', '/usr/bin/pwsh', {}, (p) => p === '/bin/bash'), { shellPath: '/bin/bash', pinned: '/bin/bash', dialect: 'posix' });
  assert.equal(shellProgram('C:\\Program Files\\Git\\bin\\BASH.EXE'), 'bash');
  /* Wiring: every terminal Glass types into is opened with that decision, and the dialect is its. */
  const runner = fs.readFileSync('src/rituals/runner.ts', 'utf8');
  assert.match(runner, /function newTerminal\(style\?: TermStyle\): vscode\.Terminal \{[\s\S]*?const sh = glassShell\(\);\n\s*return vscode\.window\.createTerminal\(\{\n\s*name: style\?\.name \|\| TERM_NAME,\n\s*shellPath: sh\.pinned,/);
  assert.match(runner, /return glassTerminalShell\(process\.platform, vscode\.env\.shell, process\.env, fs\.existsSync\);/);
  assert.equal((runner.match(/vscode\.window\.createTerminal\(/g) || []).length, 1, 'newTerminal is the only terminal the runner opens');
  /* A Windows terminal Glass did not open is never typed a shell line: a Glass terminal opens instead. */
  assert.match(runner, /if \(!target\.isNew && process\.platform === 'win32' && !isGlassTerminal\(target\.terminal\)\) \{[\s\S]*?target = \{ terminal: newTerminal\(style\), isNew: true \};/);
  assert.match(runner, /return o\?\.env\?\.AIOS_GLASS_TERM === '1';/);
});

test('insert path: on Windows only into a terminal Glass opened, quoted for its shell; elsewhere POSIX as before (the review\'s low)', () => {
  const amp = 'C:\\docs\\a & calc.md';
  assert.deepEqual(pathInsertion('win32', false, 'powershell', amp), { copyInstead: true }, 'a terminal Glass did not open may be cmd: copied, never typed');
  assert.deepEqual(pathInsertion('win32', true, 'powershell', amp), { text: "'C:\\docs\\a & calc.md' " });
  assert.deepEqual(pathInsertion('win32', true, 'powershell', 'C:\\d\\don\'t.md'), { text: "'C:\\d\\don''t.md' " });
  assert.deepEqual(pathInsertion('win32', true, 'posix', 'C:/d/don\'t.md'), { text: "'C:/d/don'\\''t.md' " }, 'a Git Bash Glass terminal');
  assert.deepEqual(pathInsertion('darwin', false, 'posix', '/Users/op/notes/a.md'), { text: '/Users/op/notes/a.md ' }, 'a plain path bare, as before');
  assert.deepEqual(pathInsertion('darwin', false, 'posix', '/Users/op/a b.md'), { text: "'/Users/op/a b.md' " });
  const view = fs.readFileSync('src/files/filesView.ts', 'utf8');
  assert.match(view, /const ins = pathInsertion\(process\.platform, glassTerm, glassTerminalShell\(process\.platform, vscode\.env\.shell, process\.env, fs\.existsSync\)\.dialect, msg\.path\);/);
  assert.match(view, /if \('copyInstead' in ins\) \{\n\s*await vscode\.env\.clipboard\.writeText\(msg\.path\);/);
  assert.equal((view.match(/\.sendText\(/g) || []).length, 1, 'the one typed path goes through pathInsertion');
  assert.match(view, /t\.show\(true\); t\.sendText\(ins\.text, false\);/);
});

/* ── LIVE: the lines bound by real shells ─────────────────────────────────────────────────────── */

/** A program that records its arguments (ASCII-escaped JSON) in the file AIOS_ARGS_OUT names. */
function echoProgram(dir: string): string {
  const js = path.join(dir, 'echo.js');
  fs.writeFileSync(js, "require('fs').writeFileSync(process.env.AIOS_ARGS_OUT, JSON.stringify(process.argv.slice(2)).replace(/[\\u0080-\\uffff]/g, (c) => '\\\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')));\n");
  return js;
}
const PROMPT = (intent: string) => `Find the right AIOS action for this intent and run it: \u201c${intent}\u201d. Then execute it.`;
const INTENT = 'don\'t stop, it’s $(late) & 100% ready';

test('LIVE bash (Git Bash in the Windows lane): the POSIX line arrives as written; PowerShell quoting loses the apostrophe', (t) => {
  const bash = process.platform === 'win32' ? GIT_BASH : '/bin/bash';
  if (!fs.existsSync(bash)) { t.skip(`no ${bash}`); return; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glass-bash-'));
  try {
    const js = echoProgram(dir);
    const out = path.join(dir, 'args.json');
    const fwd = (p: string) => p.replace(/\\/g, '/');
    const bind = (line: string): string[] => {
      const sh = path.join(dir, 'line.sh');
      fs.writeFileSync(sh, line + '\n');
      execFileSync(bash, [fwd(sh)], { env: { ...process.env, AIOS_ARGS_OUT: out }, stdio: 'ignore' });
      return JSON.parse(fs.readFileSync(out, 'utf8')) as string[];
    };
    const bin = `${quoteFor(fwd(process.execPath), 'posix')} ${quoteFor(fwd(js), 'posix')}`;   // what bash runs; the dialect under test is the prompt's
    const prompt = PROMPT(INTENT);
    assert.deepEqual(bind(askCmd(bin, 'ask-x', prompt, undefined, typedShellFor('win32', GIT_BASH))), ['--name', 'ask-x', prompt]);
    /* CONTROL: the dialect the platform alone chose before (#62): Git Bash reads 'don''t' as dont. */
    const old = bind(askCmd(bin, 'ask-x', prompt, undefined, typedShellFor('win32')));
    assert.notDeepEqual(old, ['--name', 'ask-x', prompt], 'PowerShell quoting does not survive bash');
    assert.ok(old[2].startsWith('Find the right AIOS action for this intent and run it: \u201cdont stop'), `control: ${JSON.stringify(old)}`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('LIVE PowerShell (AIOS_PWSH, Windows): the Ask AIOS line reaches node.exe and a .cmd shim as one argument; an ASCII quote does not', (t) => {
  const pwsh = process.env.AIOS_PWSH;
  if (!pwsh || process.platform !== 'win32') { t.skip('set AIOS_PWSH on Windows to run this'); return; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glass-ps-'));
  try {
    const js = echoProgram(dir);
    const out = path.join(dir, 'args.json');
    const shim = path.join(dir, 'claude.cmd');   // the shape npm installs: a batch file that calls node
    fs.writeFileSync(shim, `@echo off\r\n"${process.execPath}" "%~dp0echo.js" %*\r\n`);
    const bind = (line: string): string[] => {
      const ps1 = path.join(dir, 'line.ps1');
      fs.writeFileSync(ps1, '\ufeff' + line + '\r\n', 'utf8');   // a BOM: Windows PowerShell 5.1 reads a file without one as ANSI
      fs.rmSync(out, { force: true });
      execFileSync(pwsh, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', ps1], { env: { ...process.env, AIOS_ARGS_OUT: out }, stdio: 'ignore' });
      return JSON.parse(fs.readFileSync(out, 'utf8')) as string[];
    };
    const ps = 'powershell' as const;
    const bins: Array<[string, string]> = [
      ['node.exe', `& ${quoteFor(process.execPath, ps)} ${quoteFor(js, ps)}`],
      ['claude.cmd', `& ${quoteFor(shim, ps)}`],
    ];
    const version = execFileSync(pwsh, ['-NoProfile', '-Command', '$PSVersionTable.PSVersion.ToString()'], { encoding: 'utf8' }).trim();
    const prompt = PROMPT(INTENT);
    assert.equal(splitsAsNativeArg(prompt, ps), false, 'the new prompt is typed inline');
    const pointer = `Read ${path.join(dir, 'run dir', 'aios-ask-task-ask-x.md')} and follow the instructions inside.`;
    const splitBy: string[] = [];
    for (const [label, bin] of bins) {
      assert.deepEqual(bind(askCmd(bin, 'ask-x', prompt, undefined, ps)), ['--name', 'ask-x', prompt], `PowerShell ${version}, ${label}: the prompt`);
      assert.deepEqual(bind(askCmd(bin, 'ask-x', pointer, undefined, ps)), ['--name', 'ask-x', pointer], `PowerShell ${version}, ${label}: the by-file pointer`);
      /* CONTROL: the prompt as it was, the intent in ASCII quotes. */
      const old = `Find the right AIOS action for this intent and run it: "${INTENT}". Then execute it.`;
      assert.equal(splitsAsNativeArg(old, ps), true, 'the rule sends it by file');
      const got = bind(askCmd(bin, 'ask-x', old, undefined, ps));
      if (JSON.stringify(got) !== JSON.stringify(['--name', 'ask-x', old])) splitBy.push(label);
    }
    /* Windows PowerShell 5.1 splits it for both; pwsh 7.3+ at least for the .cmd shim. */
    assert.ok(splitBy.length > 0, `control: PowerShell ${version} passed the ASCII-quoted prompt intact everywhere; #62's premise needs re-reading`);
    t.diagnostic(`PowerShell ${version}: the ASCII-quoted prompt arrived changed through ${splitBy.join(' and ')}`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
