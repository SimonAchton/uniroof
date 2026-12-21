'use strict';
// Real shells for the terminal pane, kept per chat or project. Output is kept so a tab can be shown again and read by its chat.
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { WIN, MAC, userShell } = require('../platform.cjs');
const KEEP = 200000;
const strip = s => s.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '').replace(/\x1b\[(\d*)C/g, (_, n) => ' '.repeat(+n || 1)).replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\x1b[@-_]/g, '').replace(/[^\n]*\r(?!\n)/g, '').replace(/\r/g, '');
// npm unpacks the small program that starts shells on macOS without the right to run it.
function ready() { for (const arch of MAC ? ['arm64', 'x64'] : []) { const f = path.join(path.dirname(require.resolve('node-pty/package.json')), 'prebuilds', 'darwin-' + arch, 'spawn-helper'); try { if (!(fs.statSync(f).mode & 0o100)) fs.chmodSync(f, 0o755); } catch { /* not in this build */ } } }
class Terminals {
  constructor(hub) { this.hub = hub; this.all = new Map(); this.seq = 0; }
  shell() { if (!WIN) return userShell(); const p = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'PowerShell', '7', 'pwsh.exe'); return fs.existsSync(p) ? p : 'powershell.exe'; }
  list(owner) { return [...this.all.values()].filter(t => t.owner === owner).map(t => ({ id: t.id, name: t.name })); }
  open(owner, cwd, cols = 80, rows = 24) {
    ready(); const pty = require('node-pty'); fs.mkdirSync(cwd, { recursive: true }); const env = { ...process.env }; for (const k of Object.keys(env)) if (/^(ELECTRON_|CLAUDECODE$|CLAUDE_CODE_)/i.test(k)) delete env[k];
    if (!WIN) { env.TERM_PROGRAM = 'Uniroof'; if (!env.LC_ALL && !env.LC_CTYPE) env.LANG ||= MAC ? 'en_US.UTF-8' : 'C.UTF-8'; } // without a language set, shells garble letters like æ
    const id = 't' + ++this.seq; const used = new Set(this.list(owner).map(t => t.name)); let n = 1; while (used.has('Terminal ' + n)) n++;
    const p = pty.spawn(this.shell(), WIN ? ['-NoLogo'] : MAC ? ['-l'] : [], { name: 'xterm-256color', cols, rows, cwd: cwd || os.homedir(), env }); const t = { id, owner, name: 'Terminal ' + n, p, out: '' }; this.all.set(id, t);
    p.onData(d => { t.out = (t.out + d).slice(-KEEP); this.hub.emit('event', { type: 'term', id, data: d }); });
    p.onExit(() => { if (this.all.delete(id)) this.hub.emit('event', { type: 'term-end', id, owner }); }); return { id, name: t.name };
  }
  replay(id) { return this.all.get(id)?.out || ''; }
  write(id, d) { this.all.get(id)?.p.write(d); }
  resize(id, cols, rows) { if (cols > 1 && rows > 1) try { this.all.get(id)?.p.resize(cols, rows); } catch { /* just closed */ } }
  close(id) { const t = this.all.get(id); if (t) { this.all.delete(id); t.p.kill(); this.hub.emit('event', { type: 'term-end', id, owner: t.owner }); } }
  closeOwner(owner) { for (const t of this.list(owner)) this.close(t.id); }
  pids() { return [...this.all.values()].map(t => t.p.pid); }
  read(owners, lines) { // for the chat's own read_terminal tool
    const l = [...this.all.values()].filter(t => owners.includes(t.owner)); if (!l.length) return 'No terminal is open for this chat.';
    return l.map(t => `${t.name}:\n${strip(t.out).split('\n').map(x => x.trimEnd()).slice(-lines).join('\n')}`).join('\n\n');
  }
}
module.exports = { Terminals, strip, ready };
