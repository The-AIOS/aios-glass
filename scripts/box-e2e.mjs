#!/usr/bin/env node
/**
 * Does a bus message wait for the text in a session's input box, in a REAL editor (aios-app#433)?
 *
 * The unit tests feed the reader what a terminal would write. What only an editor can tell is what it passes on: whether shell
 * integration sees the command, and what the platform does to the output on the way (Windows redraws it). This starts the editor
 * with this build of Glass, a throwaway home folder and a stand-in for `claude`, and reads what arrived.
 *
 *   node scripts/box-e2e.mjs <the editor's executable> [the shell to run sessions in] [an unpacked Glass, default this folder]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), files = path.join(here, 'box-e2e');
const [editor, shell = '', glass = path.join(here, '..')] = process.argv.slice(2);
if (!editor || !fs.existsSync(editor)) { console.error(`box-e2e ✗ no such editor: ${editor || '(none given)'}`); process.exit(1); }

const home = fs.realpathSync(fs.mkdtempSync(path.join(process.platform === 'darwin' ? '/tmp' : os.tmpdir(), 'gbox-')));   // short: the editor puts a socket under it
const at = (...p) => path.join(home, ...p), bin = at('bin');
for (const d of [bin, at('.aios', 'spawn-inbox'), at('aios', 'vault'), at('ud', 'User')]) fs.mkdirSync(d, { recursive: true });
fs.copyFileSync(path.join(files, 'claude-standin.cjs'), path.join(bin, 'claude-standin.cjs'));
if (process.platform === 'win32') fs.writeFileSync(path.join(bin, 'claude.cmd'), `@"${process.execPath}" "%~dp0claude-standin.cjs" %*\r\n`);
else fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\nexec "${process.execPath}" "${bin}/claude-standin.cjs" "$@"\n`, { mode: 0o755 });
for (const f of ['.zshrc', '.zprofile', '.bashrc', '.bash_profile']) fs.writeFileSync(at(f), `export PATH="${bin}:$PATH"\n`);   // a login shell may rebuild PATH
fs.writeFileSync(at('ud', 'User', 'settings.json'), JSON.stringify({ 'aiosGlass.frameworkPath': at('aios'), 'security.workspace.trust.enabled': false, 'window.restoreWindows': 'none', 'telemetry.telemetryLevel': 'off', 'workbench.startupEditor': 'none' }));

const env = { ...process.env, HOME: home, USERPROFILE: home, BOX_E2E_SHELL: shell };
const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') || 'PATH';
env[pathKey] = bin + path.delimiter + env[pathKey];
for (const k of Object.keys(env)) if (/^(CLAUDE|AIOS_|ELECTRON_|VSCODE_)/.test(k)) delete env[k];
const child = spawn(editor, [`--user-data-dir=${at('ud')}`, `--extensions-dir=${at('ext')}`, `--extensionDevelopmentPath=${path.resolve(glass)}`, `--extensionDevelopmentPath=${path.join(files, 'driver')}`,
  '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', '--disable-updates', '--disable-telemetry', '--disable-gpu', '--use-mock-keychain', '--use-inmemory-secretstorage',
  '--disable-extension', 'vscode.git', '--disable-extension', 'vscode.github-authentication', ...(process.platform === 'linux' ? ['--no-sandbox'] : []), at('aios')], { env, stdio: 'ignore' });

const results = () => { try { return JSON.parse(fs.readFileSync(at('results.json'), 'utf8')); } catch { return undefined; } };
const end = Date.now() + 9 * 60_000;
while (!results()?.done && Date.now() < end && child.exitCode === null) await new Promise((r) => setTimeout(r, 1000));
await new Promise((r) => setTimeout(r, 2000));
if (child.exitCode === null) child.kill();
const logs = []; const walk = (d) => { for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/Glass.*\.log$/.test(e.name)) logs.push(fs.readFileSync(p, 'utf8')); } };
walk(at('ud', 'logs'));

const r = results() ?? {}, s = r.steps ?? {}, bad = [];
const want = (what, ok, got) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : `\n     ${JSON.stringify(got)}`}`); if (!ok) bad.push(what); };
const once = (step, text) => s[step]?.sent.length === 1 && s[step].sent[0].split(text).length === 2 && s[step].sent[0].endsWith(text) && !s[step].held.length;
if (r.error) want(`the run: ${r.error}`, false, r.error);
want('text in the box: nothing is typed and the message waits', s['text in the box']?.sent.length === 0 && s['text in the box'].held.length === 1, s['text in the box']);
want('the box is emptied: the message goes out, alone', once('box emptied', 'message one') && !s['box emptied'].sent[0].includes('half'), s['box emptied']);
want('a grey suggestion does not hold a message', once('grey suggestion', 'message two'), s['grey suggestion']);
for (const n of ['Enter lost', 'Enter lost, many rows', 'Enter lost, drawn as a label']) want(`${n}: delivered once, whole`, !!s[n] && once(n, s[n].text), s[n]);
if (bad.length) console.log('--- Glass\'s log\n' + logs.join('\n'));
try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 }); } catch { /* the editor may still hold a file */ }
process.exit(bad.length ? 1 : 0);
