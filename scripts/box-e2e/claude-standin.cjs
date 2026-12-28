/** A stand-in for Claude Code's screen: a prompt box between two rules as wide as the terminal, redrawn in place, that takes keys
 *  and records what it is sent, with the registry entry and the transcript Glass looks at. It never talks to anything.
 *  In the home folder: SUGGEST draws a grey suggestion while the box is empty; LOSE swallows the next Enter. */
const fs = require('fs'), os = require('os'), path = require('path');
const H = os.homedir(), at = (f) => path.join(H, f), has = (f) => fs.existsSync(at(f));
if (process.argv.includes('--version')) { console.log('2.1.351 (Claude Code)'); process.exit(0); }
const name = process.argv[process.argv.indexOf('--name') + 1], sid = 'abcdef12-3456-4890-abcd-ef1234567890';
const conf = process.env.CLAUDE_CONFIG_DIR || at('.claude');
for (const d of ['projects/-x', 'sessions']) fs.mkdirSync(path.join(conf, d), { recursive: true });
const rec = (o) => fs.appendFileSync(path.join(conf, 'projects/-x', sid + '.jsonl'), JSON.stringify({ sessionId: sid, cwd: H, timestamp: new Date().toISOString(), ...o }) + '\n');
rec({ type: 'agent-name', agentName: name });
fs.writeFileSync(path.join(conf, 'sessions', process.pid + '.json'), JSON.stringify({ pid: process.pid, name, sessionId: sid, status: 'idle', cwd: H, version: '2.1.351', kind: 'interactive', startedAt: Date.now() }));
let text = '';
/** Rows as Claude Code breaks them: at the terminal's width, two columns in. A text too tall for the terminal shows its end, and
 *  the rule above says how many rows do not. */
function rows() {
  const shown = text.length > 800 ? '[Pasted text #1]' : text, w = process.stdout.columns - 4, out = [];
  for (let i = 0; i === 0 || i < shown.length; i += w) out.push(shown.slice(i, i + w));
  return out;
}
function draw() {
  const rule = '─'.repeat(process.stdout.columns), all = rows(), fits = Math.max(3, Math.floor(process.stdout.rows / 2) - 5), r = all.slice(-fits), up = all.length - r.length;
  const over = up ? `─── ↑ ${up} more `.padEnd(process.stdout.columns, '─') : rule;
  if (!text && has('SUGGEST')) r[0] = '\x1b[2mrun the tests\x1b[0m';
  process.stdout.write('\x1b[H' + ['⏺ ok', '', over, ...r.map((x, i) => (i || up ? '  ' : '❯ ') + x), rule, '  ⏵⏵ auto mode on'].map((l) => l + '\x1b[K').join('\r\n') + '\x1b[J' + `\x1b[${3 + r.length};${3 + (text ? r[r.length - 1].length : 0)}H`);
}
process.stdout.write('\x1b[?1049h\x1b[2J');
process.stdin.setRawMode(true); process.stdin.setEncoding('utf8');
process.stdout.on('resize', draw); draw();
let grey = false; setInterval(() => { if (grey !== has('SUGGEST')) { grey = !grey; draw(); } }, 200);
process.stdin.on('data', (k) => {
  k = k.replace(/\x1b\[[?>\d;]*[A-Za-z]|\x1b\][^\x07]*\x07/g, '');
  for (const c of k) {
    if (c === '\r') {
      if (has('LOSE')) { fs.unlinkSync(at('LOSE')); continue; }
      if (text.trim()) { rec({ type: 'user', message: { role: 'user', content: text } }); fs.appendFileSync(at('sent.txt'), text + '\n'); }
      text = '';
    } else if (c === '\x15') text = '';
    else if (c >= ' ') text += c;
  }
  draw();
});
