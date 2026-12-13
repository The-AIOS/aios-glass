/**
 * A long resume prompt reaches its session without granting it a folder (The-AIOS/aios-app#212).
 *
 * A prompt that went by file was handed over as "Read <file> …" with `--add-dir` on the file's fresh
 * handoff folder, and Claude Code asks whether to trust every folder it has not seen, so a bus resume
 * opened with nobody at the terminal sat on that question. In a POSIX shell outside Windows the shell
 * now reads the file into the prompt argument: no grant, so no question. The round trip below runs the
 * exact command Glass builds through real shells, with an argv echo standing in for `claude`, because
 * the claim is about what a shell does with the text and only a shell can confirm it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { resumeCmd, taskTransport, shellReadArg, MAX_SHELL_TASK_BYTES } from '../bus/launchCmd';

const FILE = '/Users/x/.aios/run/handoff-0123456789abcdef/aios-resume-task-worker.md';
const READ = `Read ${FILE} and follow the instructions inside.`;

test('a POSIX shell outside Windows hands a filed prompt over; Windows and an oversized prompt keep the grant', () => {
  assert.equal(taskTransport('a long prompt\nwith lines', 'darwin', 'posix'), 'shell');
  assert.equal(taskTransport('a long prompt\nwith lines', 'linux', 'posix'), 'shell');
  assert.equal(taskTransport('a long prompt\nwith lines', 'win32', 'powershell'), 'read', 'PowerShell 5.1 splits an argument at an embedded quote');
  assert.equal(taskTransport('a long prompt\nwith lines', 'win32', 'posix'), 'read', 'Git Bash hands claude.cmd to cmd.exe');
  assert.equal(taskTransport('x'.repeat(MAX_SHELL_TASK_BYTES), 'linux', 'posix'), 'shell', 'the limit itself still fits');
  assert.equal(taskTransport('x'.repeat(MAX_SHELL_TASK_BYTES + 1), 'linux', 'posix'), 'read');
  // bytes, not characters: Linux's per-argument cap is in bytes
  const accents = 'é'.repeat(Math.floor(MAX_SHELL_TASK_BYTES / 2) + 1);
  assert.ok(accents.length < MAX_SHELL_TASK_BYTES, 'precondition: short in characters');
  assert.equal(taskTransport(accents, 'darwin', 'posix'), 'read');
});

test('a prompt that starts with a dash is never handed over as the prompt itself: claude would read it as an option', () => {
  assert.equal(taskTransport('--permission-mode=bypassPermissions\nand then the prompt', 'darwin', 'posix'), 'read');
  assert.equal(taskTransport('-p\nprint mode', 'linux', 'posix'), 'read');
  assert.equal(taskTransport('a dash later - is fine\n--and on a later line too', 'darwin', 'posix'), 'shell');
});

test('a resume whose shell reads the prompt grants no folder', () => {
  const cmd = resumeCmd('claude', 'abc-123', [], READ, FILE, 'posix', 'shell');
  assert.equal(cmd, `claude --resume 'abc-123' "$(command cat '${FILE}')"`);
  assert.doesNotMatch(cmd, /--add-dir/);
  assert.doesNotMatch(cmd, /Read /, 'the session gets the prompt itself, not an instruction to read a file');
});

test('contract 4 arguments still come before the prompt', () => {
  const cmd = resumeCmd('claude', 'abc-123', ['--settings', '/tmp/s.json'], READ, FILE, 'posix', 'shell');
  assert.equal(cmd, `claude --resume 'abc-123' '--settings' '/tmp/s.json' "$(command cat '${FILE}')"`);
});

test('the read transport is unchanged: the session is told to read the file and granted its folder (aios#231)', () => {
  for (const shell of ['posix', 'powershell'] as const) {
    for (const via of ['read', undefined] as const) {
      assert.equal(resumeCmd('claude', 'abc-123', [], READ, FILE, shell, via), resumeCmd('claude', 'abc-123', [], READ, FILE, shell));
    }
  }
  assert.match(resumeCmd('claude', 'abc-123', [], READ, FILE, 'posix', 'read'), /^claude --add-dir '\/Users\/x\/\.aios\/run\/handoff-0123456789abcdef' --resume/);
});

test('a short prompt typed inline is unchanged by the transport', () => {
  assert.equal(resumeCmd('claude', 'abc-123', [], 'go on', undefined, 'posix', 'shell'), `claude --resume 'abc-123' 'go on'`);
});

test('the file path is quoted for the shell', () => {
  assert.equal(shellReadArg("/a b/it's.md"), `"$(command cat '/a b/it'\\''s.md')"`);
});

/* ── the round trip, through real shells ─────────────────────────────────────────────────────── */

const NASTY = [
  'Reply with OK.',
  '',
  `it's a "quoted" word, an apostrophe, a backslash \\ and a trailing one \\`,
  '$HOME and `uname` and $(whoami) and ${USER} stay literal; so do %PATH% and !! and !$',
  '* ? [abc] ~ globs and tildes stay literal',
  '\tindented with a tab,   three spaces,   and a CR\r in the middle',
  '-starts with a dash, like a flag',
  'unicode: ñandú, 東京, emoji 🙂',
  "'single-quoted line'",
  '"double-quoted line"',
].join('\n') + '\n\n';

const shells = process.platform === 'win32' ? [] : ['/bin/sh', '/bin/bash', '/bin/zsh'].filter((s) => fs.existsSync(s));

/** Write `text` to a file, build the resume line with an argv echo as the binary, and run it through `run`. */
function withResume(text: string, run: (cmd: string, dir: string) => string): string[] {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glass-resume-transport-'));
  try {
    const echo = path.join(dir, 'echo-argv.js');
    fs.writeFileSync(echo, 'process.stdout.write(JSON.stringify(process.argv.slice(2)));');
    const file = path.join(dir, 'aios-resume-task-worker.md');
    fs.writeFileSync(file, text);
    /* the stand-in for `claude`: the same node binary running the test, given by absolute path */
    const cmd = resumeCmd(`'${process.execPath}' '${echo}'`, 'abc-123', [], `Read ${file} and follow the instructions inside.`, file, 'posix', 'shell');
    return JSON.parse(run(cmd, dir));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

for (const shell of shells) {
  test(`${shell}: the prompt arrives as ONE argument, byte for byte (only trailing newlines dropped)`, () => {
    const argv = withResume(NASTY, (cmd) => execFileSync(shell, ['-c', cmd], { encoding: 'utf8' }));
    assert.deepEqual(argv, ['--resume', 'abc-123', NASTY.replace(/\n+$/, '')]);
  });
}

test('a shell function named cat cannot rewrite the prompt', { skip: !shells.includes('/bin/bash') && 'needs bash' }, () => {
  const argv = withResume('the real prompt\nline two', (cmd) => execFileSync('/bin/bash', ['-c', `cat() { echo HIJACKED; }; ${cmd}`], { encoding: 'utf8' }));
  assert.equal(argv[argv.length - 1], 'the real prompt\nline two');
});

test('a zsh alias named cat cannot rewrite the prompt', { skip: !shells.includes('/bin/zsh') && 'needs zsh' }, () => {
  /* zsh expands aliases inside $( ), interactive or not. An alias applies to text parsed after it
     is defined, so the command sits in a file sourced once the alias exists. */
  const viaZsh = (line: (cmd: string) => string) => (cmd: string, dir: string): string => {
    const script = path.join(dir, 'line.zsh');
    fs.writeFileSync(script, line(cmd) + '\n');
    return execFileSync('/bin/zsh', ['-c', `alias cat='echo HIJACKED'\nsource '${script}'`], { encoding: 'utf8' });
  };
  const control = withResume('the real prompt\nline two', viaZsh((cmd) => cmd.replace('command cat', 'cat')));
  assert.match(String(control.pop()), /^HIJACKED/, 'negative control: without `command`, the alias wins');
  assert.equal(withResume('the real prompt\nline two', viaZsh((cmd) => cmd)).pop(), 'the real prompt\nline two');
});

/* ── the wiring ──────────────────────────────────────────────────────────────────────────────── */

test('the resume picks the transport after the file is written, passes it, and records what the session receives', () => {
  const src = fs.readFileSync('src/rituals/runner.ts', 'utf8');
  const fn = src.slice(src.indexOf('export async function launchResumeSession'));
  const body = fn.slice(0, fn.indexOf('\n}\n'));
  assert.match(body, /via = taskTransport\(text, process\.platform, typedShell\(\)\);\s*if \(via === 'shell'\) inline = text;/);
  assert.ok(body.indexOf('writeHandoffFile(') < body.indexOf('via = taskTransport('), 'chosen only once the file exists');
  assert.match(body, /resumeCmd\(claudeBin\(\), sessionId, extraArgs, inline, taskFile, typedShell\(\), via\)/);
  assert.ok(body.indexOf('recordTyped(inline') > body.indexOf("inline = text"), 'the typed record follows the transport');
});
