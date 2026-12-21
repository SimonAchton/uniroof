'use strict';
// Separate copies of a git folder (worktrees), one per chat: what would be lost by removing one, and removing it.
// Setup and cleanup commands come from the app's own settings only, never from a file in the project: a project you opened must not be able to run something by itself.
const fs = require('node:fs'); const path = require('node:path'); const { exec } = require('node:child_process'); const { git } = require('./panes/files.cjs'); const { WIN, inUse } = require('./platform.cjs');

const real = p => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
const root = async cwd => real((await git(cwd, ['rev-parse', '--show-toplevel'])).trim());
const count = s => s.split('\n').filter(Boolean).length;

// { path, gone, dirty: files not committed, ahead: commits found on no other branch, tip }
async function state(c, base) {
  const home = await root(c.copyOf); const ref = 'refs/heads/' + c.branch; const tip = (await git(home, ['rev-parse', '--verify', '--quiet', ref]).catch(() => '')).trim();
  const gone = !fs.existsSync(c.cwd); let at = null, dirty = 0; const heads = tip ? [ref] : [];
  if (!gone) {
    at = await root(c.cwd); const r = path.relative(real(base), at); if (!r || r.startsWith('..') || path.isAbsolute(r)) throw new Error('This folder is not a separate copy made by Uniroof, so it is left alone.');
    dirty = count(await git(at, ['status', '--porcelain', '--untracked-files=all'])); heads.push((await git(at, ['rev-parse', 'HEAD'])).trim());
  }
  const ahead = heads.length ? Number(await git(home, ['rev-list', '--count', ...heads, '--not', '--exclude=' + c.branch, '--branches', '--remotes'])) : 0;
  return { path: at, home, gone, dirty, ahead, tip };
}
function run(command, cwd, env) { // resolves to { ok, out }
  return new Promise(done => exec(command, { cwd, windowsHide: true, timeout: 15 * 60e3, maxBuffer: 20e6, env: { ...process.env, ...env } }, (e, out, err) => done({ ok: !e, out: (String(out) + String(err)).trim().slice(-1500) || e?.message || '' })));
}
// Windows keeps a folder in place while any program works in it, and git would empty the folder before noticing. Renaming it there and back shows that it is free.
// macOS and Linux would pull the folder away from under the program, so there we ask which folders are in use.
async function free(dir, ms = 10000) {
  const t = Date.now(); const aside = dir + '-removing';
  for (;;) {
    try { if (WIN) await fs.promises.rename(dir, aside); else if (await inUse(dir)) throw new Error('in use'); break; } catch { if (Date.now() - t > ms) throw new Error('A program is still working in the copy, so nothing was removed. If other GPT chats are busy, wait for them to finish, close anything you opened from that folder, and try again.'); await new Promise(r => setTimeout(r, 300)); }
  }
  if (WIN) await fs.promises.rename(aside, dir);
}
// seen: the state the user agreed to. Anything that turned up since then stops the removal.
async function remove(c, base, seen, cleanup) {
  const same = s => s.dirty === seen?.dirty && s.ahead === seen?.ahead && s.tip === seen?.tip; let s = await state(c, base);
  if (!same(s)) throw new Error('The copy has changed since you looked. Nothing was removed. Try again.');
  if (!s.gone) await free(s.path);
  if (cleanup && !s.gone) {
    const r = await run(cleanup, c.cwd, { UNIROOF_SOURCE: c.copyOf, UNIROOF_COPY: c.cwd }); if (!r.ok) throw new Error('The cleanup command failed, so nothing was removed. ' + r.out.slice(-300));
    const now = await state(c, base); if (now.ahead !== s.ahead || now.tip !== s.tip || now.dirty > s.dirty) throw new Error('The cleanup command left new changes in the copy, so nothing was removed.'); s = now;
  }
  if (s.gone) await git(s.home, ['worktree', 'prune']);
  else try { await git(s.home, ['worktree', 'remove', ...(s.dirty ? ['--force'] : []), s.path], 120000); } catch (e) {
    if (!fs.existsSync(path.join(s.path, '.git'))) { await fs.promises.rm(s.path, { recursive: true, force: true }).catch(() => {}); await git(s.home, ['worktree', 'prune']); } // emptied, only a leftover folder
    else throw new Error('Git could not remove the copy. ' + String(e.message).split('\n').slice(1).join(' ').trim().slice(0, 300));
  }
  if (s.tip) await git(s.home, ['update-ref', '-d', 'refs/heads/' + c.branch, s.tip]); // only if the branch is still where the user saw it
  return s;
}
module.exports = { state, remove, run, root };
