'use strict';
// Read-only views of a chat's folder: listing, reading, finding files, and what git says has changed.
const fs = require('node:fs'); const path = require('node:path'); const { execFile } = require('node:child_process');
const SKIP = new Set(['.git', 'node_modules', '__pycache__', '.venv', 'venv', '.next', 'Intermediate', 'DerivedDataCache', 'Saved']); const MAX = 400000;
const inside = (root, p) => { const full = path.resolve(root, p || '.'); const r = path.relative(path.resolve(root), full); if (r.startsWith('..') || path.isAbsolute(r)) throw new Error('That file is outside the chat folder.'); return full; };
async function dir(root, rel) {
  const d = inside(root, rel); const l = await fs.promises.readdir(d, { withFileTypes: true }).catch(() => []);
  return l.filter(e => e.name !== '.git').map(e => ({ name: e.name, dir: e.isDirectory(), path: path.relative(root, path.join(d, e.name)) })).sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name, undefined, { numeric: true })).slice(0, 1000);
}
async function read(root, rel) {
  const f = inside(root, rel); const st = await fs.promises.stat(f); const info = { path: f, size: st.size, name: path.basename(f) }; if (/\.(png|jpe?g|gif|webp|svg|bmp|ico)$/i.test(f)) return { ...info, image: true };
  const h = await fs.promises.open(f); try { const b = Buffer.alloc(Math.min(st.size, MAX)); await h.read(b, 0, b.length, 0); if (b.subarray(0, 8000).includes(0)) return { ...info, binary: true }; return { ...info, text: b.toString('utf8'), cut: st.size > MAX }; } finally { await h.close(); }
}
const cache = new Map();
async function find(root, q) { // for "@": file names containing the letters typed
  let c = cache.get(root); if (!c || Date.now() - c.at > 60000) {
    const out = []; const todo = ['']; const t0 = Date.now(); // breadth first, so files near the top are always found
    while (todo.length && out.length < 20000 && Date.now() - t0 < 1500) { const d = todo.shift(); for (const e of await fs.promises.readdir(path.join(root, d), { withFileTypes: true }).catch(() => [])) { if (e.isDirectory()) { if (!SKIP.has(e.name)) todo.push(path.join(d, e.name)); } else if (e.isFile()) out.push(path.join(d, e.name)); } }
    cache.set(root, c = { at: Date.now(), out });
  }
  const l = q.toLowerCase().replace(/\//g, path.sep); const score = p => { const b = path.basename(p).toLowerCase(); return b.startsWith(l) ? 0 : b.includes(l) ? 1 : p.toLowerCase().includes(l) ? 2 : 9; };
  return c.out.map(p => [score(p), p]).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0] || a[1].length - b[1].length).slice(0, 8).map(x => x[1]);
}
const git = (cwd, args, timeout = 60000) => new Promise((ok, bad) => execFile('git', ['-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false', ...args], { cwd, windowsHide: true, timeout, maxBuffer: 30e6, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } }, (e, out) => e ? bad(e) : ok(out)));
// A second working folder of the same git project on its own branch, so two chats never write over each other.
async function separate(cwd, base, id) {
  let root, sub; try { root = (await git(cwd, ['rev-parse', '--show-toplevel'])).trim(); sub = (await git(cwd, ['rev-parse', '--show-prefix'])).trim(); await git(cwd, ['rev-parse', '--verify', 'HEAD']); } catch { throw new Error('This needs a git folder with at least one commit.'); }
  const to = path.join(base, path.basename(root) + '-' + id); const branch = 'uniroof/' + id; fs.mkdirSync(base, { recursive: true });
  try { await git(root, ['worktree', 'add', '-b', branch, to, 'HEAD'], 120000); } catch (e) { throw new Error('Git could not make the copy: ' + String(e.message).split('\n').slice(1).join(' ').trim().slice(0, 300)); }
  return { cwd: path.join(to, sub), branch };
}
async function changes(cwd) {
  const asked = [git(cwd, ['branch', '--show-current']), git(cwd, ['rev-parse', '--verify', 'HEAD']).then(() => true, () => false), git(cwd, ['ls-files', '--others', '--exclude-standard', '-z', '--', '.'])]; asked.forEach(p => p.catch(() => {})); // side by side: on a busy computer every start of git takes a second
  let branch; try { await git(cwd, ['rev-parse', '--is-inside-work-tree']); branch = (await asked[0]).trim(); } catch { return { git: false, files: [] }; }
  const head = await asked[1]; const files = [];
  const raw = await git(cwd, ['diff', ...(head ? ['HEAD'] : ['--cached']), '--no-color', '--no-ext-diff', '--no-textconv', '--relative', '--', '.']);
  for (const part of raw.split(/^(?=diff --git )/m).filter(Boolean)) {
    const name = (part.match(/^\+\+\+ b\/(.+)$/m) || part.match(/^--- a\/(.+)$/m) || part.match(/^diff --git a\/(.+?) b\//m) || [])[1]?.trim() || '?'; const at = part.search(/^@@/m); const body = at < 0 ? '' : part.slice(at);
    files.push({ path: name, state: /^new file/m.test(part) ? 'new' : /^deleted file/m.test(part) ? 'deleted' : 'changed', add: (body.match(/^\+/gm) || []).length, del: (body.match(/^-/gm) || []).length, diff: body.slice(0, 200000), binary: at < 0 });
  }
  const fresh = (await asked[2]).split('\0').filter(Boolean); const more = Math.max(0, fresh.length - 200);
  for (const f of fresh.slice(0, 200)) { const r = await read(cwd, f).catch(() => null); const l = r?.text ? r.text.replace(/\n$/, '').split(/\r?\n/) : null; files.push({ path: f, state: 'new', add: l?.length || 0, del: 0, binary: !l, diff: l ? `@@ -0,0 +1,${l.length} @@\n` + l.slice(0, 2000).map(x => '+' + x).join('\n') : '' }); }
  return { git: true, branch, files: files.sort((a, b) => a.path.localeCompare(b.path)), more };
}
// Takes one change back, as the changes pane shows it: a whole new file (to the Recycle Bin or Trash), a deleted file (brought back), or one piece of a changed file.
async function undo(cwd, rel, state, hunk, trash) {
  const full = inside(cwd, rel); let root, prefix; try { root = (await git(cwd, ['rev-parse', '--show-toplevel'])).trim(); prefix = (await git(cwd, ['rev-parse', '--show-prefix'])).trim(); } catch { throw new Error('This folder is not a git project.'); }
  const p = (prefix + rel).replace(/\\/g, '/');
  if (state === 'new') { await trash(full); await git(root, ['rm', '--cached', '--quiet', '--ignore-unmatch', '--', p]).catch(() => {}); return { done: 'trash' }; }
  if (state === 'deleted' || !hunk) { await git(root, ['checkout', 'HEAD', '--', p]); return { done: 'restore' }; }
  // Done here rather than with git apply, which rewrites every line ending of the file on Windows.
  const text = await fs.promises.readFile(full, 'utf8'); const eol = text.includes('\r\n') ? '\r\n' : '\n'; const lines = text.split(/\r?\n/);
  const rows = hunk.split('\n').map(l => l.replace(/\r$/, '')); const head = rows.shift().match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/); if (!head) throw new Error('This change could not be read.');
  const now = [], was = []; for (const r of rows) { if (r[0] === ' ' || r[0] === '+') now.push(r.slice(1)); if (r[0] === ' ' || r[0] === '-') was.push(r.slice(1)); if (r === '') { now.push(''); was.push(''); } }
  while (now.length && was.length && now.at(-1) === '' && was.at(-1) === '' && rows.at(-1) === '') { now.pop(); was.pop(); rows.pop(); }
  const want = Number(head[1]) - (head[2] === '0' ? 0 : 1); const fits = i => now.every((l, k) => lines[i + k] === l); let at = -1;
  for (let d = 0; d <= lines.length; d++) { if (want - d >= 0 && fits(want - d)) { at = want - d; break; } if (fits(want + d) && want + d + now.length <= lines.length) { at = want + d; break; } }
  if (at < 0) throw new Error('This change no longer matches the file. Refresh and try again.');
  lines.splice(at, now.length, ...was); await fs.promises.writeFile(full, lines.join(eol));
  return { done: 'hunk' };
}
module.exports = { dir, read, find, changes, inside, separate, undo, git };
