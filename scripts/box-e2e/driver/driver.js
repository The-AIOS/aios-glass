/** Runs inside the editor beside Glass: opens a session, leaves text in its box, sends it messages over the inbox, and writes what
 *  arrived to results.json. scripts/box-e2e.mjs starts it and judges. */
const vscode = require('vscode'), fs = require('fs'), os = require('os'), path = require('path');
const H = os.homedir(), at = (f) => path.join(H, f), inbox = path.join(H, '.aios', 'spawn-inbox');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
exports.activate = async () => {
  const out = { steps: {} }, save = () => fs.writeFileSync(at('results.json'), JSON.stringify(out, null, 2));
  const sent = () => { try { return fs.readFileSync(at('sent.txt'), 'utf8').split('\n').filter(Boolean); } catch { return []; } };
  const held = () => fs.readdirSync(inbox).filter((f) => /\.json/.test(f));
  const until = async (f, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await sleep(300); } return false; };
  const drop = (n, prompt) => fs.writeFileSync(path.join(inbox, n + '.json'), JSON.stringify({ action: 'send', name: 'demo', from: 'lead', surface: 'glass', prompt }));
  const step = async (n, what) => { const before = sent().length; const extra = await what(before); out.steps[n] = { sent: sent().slice(before), held: held(), ...extra }; save(); };
  try {
    const glass = vscode.extensions.all.find((e) => e.id.toLowerCase().endsWith('.aios-glass'));
    if (!await until(() => glass && glass.isActive, 90_000)) throw new Error('Glass did not start');
    const shellPath = process.env.BOX_E2E_SHELL || undefined;
    const other = vscode.window.createTerminal({ name: 'other', shellPath }), t = vscode.window.createTerminal({ name: 'demo', shellPath });
    t.show(); t.sendText('claude --name demo');
    const conf = path.join(H, '.claude', 'sessions');
    if (!await until(() => fs.existsSync(conf) && fs.readdirSync(conf).length > 0, 60_000)) throw new Error('the stand-in did not start');
    out.integration = !!t.shellIntegration; await sleep(9000);
    other.show(); await sleep(500);
    await step('text in the box', async () => { t.sendText('half a prom', false); await sleep(1500); drop('one', 'message one'); await sleep(25_000); });
    await step('box emptied', async (n) => { t.sendText('\x15', false); await until(() => sent().length > n && !held().length, 60_000); });
    await step('grey suggestion', async (n) => { fs.writeFileSync(at('SUGGEST'), ''); await sleep(800); drop('two', 'message two'); await until(() => sent().length > n && !held().length, 60_000); fs.unlinkSync(at('SUGGEST')); });
    const long = 'the long brief '.repeat(60);
    for (const [n, text] of [['Enter lost', 'message three'], ['Enter lost, many rows', long.slice(0, 700) + ' END'], ['Enter lost, drawn as a label', long.slice(0, 860) + ' END']]) {
      await step(n, async (b) => { await sleep(9000); fs.writeFileSync(at('LOSE'), ''); drop('m' + text.length, text); await until(() => sent().length > b && !held().length, 90_000); await sleep(3000); return { text }; });
    }
  } catch (e) { out.error = String(e && e.stack || e); }
  out.done = true; save();
  setTimeout(() => vscode.commands.executeCommand('workbench.action.quit'), 300);
};
