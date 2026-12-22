'use strict';
// What differs between Windows, macOS and Linux outside the window itself: the user's shell and PATH, ending programs, and folders in use.
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const { execFile } = require('node:child_process');
const WIN = process.platform === 'win32', MAC = process.platform === 'darwin';
const out = (cmd, args, options) => new Promise(done => { const p = execFile(cmd, args, { maxBuffer: 20e6, ...options }, (_, text) => done(String(text || ''))); p.stdin?.end(); });

// Folder names as a key: Windows and macOS see "Shop" and "shop" as the same folder, Linux does not.
const fold = p => WIN || MAC ? p.toLowerCase() : p;

function userShell() { let own = ''; try { own = os.userInfo().shell; } catch { /* no entry for this user */ } return [own, process.env.SHELL, '/bin/zsh', '/bin/bash'].find(s => s && fs.existsSync(s)) || '/bin/sh'; }
// Started from the Dock or an app menu, a program gets only the system's own PATH, so node, codex and the other agents would not be found.
// The user's login shell knows the full one. Only PATH is taken over. In a terminal it is already right.
async function fullPath() {
  if (WIN || process.env.TERM) return; const mark = '--uniroof--';
  const text = await out(userShell(), ['-ilc', `echo ${mark}; /usr/bin/env`], { timeout: 5000, killSignal: 'SIGKILL' }); const found = text.split(mark)[1]?.match(/^PATH=(.+)$/m)?.[1]; if (!found) return;
  process.env.PATH = [...new Set([...found.split(path.delimiter), ...(process.env.PATH || '').split(path.delimiter)])].filter(Boolean).join(path.delimiter);
}
// Ends programs together with everything they started.
async function endAll(pids) {
  if (!pids.length) return; if (WIN) { await out('taskkill', ['/f', '/t', ...pids.flatMap(p => ['/pid', String(p)])], { windowsHide: true }); return; }
  const rows = (await out('ps', ['-A', '-o', 'pid=,ppid='])).split('\n').map(l => l.trim().split(/\s+/).map(Number)); const all = new Set(pids);
  for (const p of all) for (const [pid, parent] of rows) if (parent === p) all.add(pid); // a set also visits what is added on the way
  const send = signal => { for (const p of all) try { process.kill(p, signal); } catch { /* already gone */ } };
  send('SIGHUP'); await new Promise(r => setTimeout(r, 300)); send('SIGKILL'); // first the way a closing terminal does it, so shells keep their history
}
// Whether a program has this folder, or one inside it, as its working folder. For macOS and Linux; Windows shows it by refusing to rename the folder.
async function inUse(dir) {
  let l; if (MAC) l = (await out('lsof', ['-a', '-u', String(process.getuid()), '-d', 'cwd', '-Fn'], { timeout: 8000 })).split('\n').filter(x => x[0] === 'n').map(x => x.slice(1));
  else l = fs.readdirSync('/proc').filter(n => /^\d+$/.test(n)).map(n => { try { return fs.readlinkSync(`/proc/${n}/cwd`); } catch { return ''; } });
  return l.some(p => p === dir || p.startsWith(dir + path.sep));
}
module.exports = { WIN, MAC, fold, userShell, fullPath, endAll, inUse };
