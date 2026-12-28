'use strict';
// A new version of Uniroof: looks at the releases on GitHub, says so in the window, and puts the new one in place when the user presses Update and then Restart.
// Nothing is fetched or changed without those two presses. GitHub is only asked for its latest release; nothing about the user, the chats or this computer is sent.
//   1 the zip is fetched from this project's own releases, and thrown away unless its size and SHA-256 are the ones GitHub gives for it
//   2 it is unpacked beside the folder in use, in <folder>-update; Anthropic's part is fetched too if Claude is set up here, so that it works at once afterwards
//   3 when no chat works any more, swap.ps1 of the new version closes Uniroof, copies the data, changes the folders, starts the new one and goes back by itself if that does not come up
// The old version and the copy of the data stay for three days. Only folders this file has written down in update.json are ever deleted.
const fs = require('node:fs'); const path = require('node:path'); const { createHash } = require('node:crypto'); const { spawn } = require('node:child_process'); const { once } = require('node:events'); const { Program } = require('./claude-program.cjs');
const REPO = 'SimonAchton/uniroof'; const PAGE = `https://github.com/${REPO}/releases`; const SOURCE = { ask: `https://api.github.com/repos/${REPO}/releases/latest`, files: `${PAGE}/download/` };
const HOUR = 3600e3; const KEEP = 72 * HOUR; const STAMP = /^\d{8}-\d{6}$/;
const numbers = v => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v || ''))?.slice(1).map(Number); const newer = (a, b) => { const x = numbers(a), y = numbers(b); if (!x || !y) return false; for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
const run = (exe, args) => new Promise((ok, bad) => { const p = spawn(exe, args, { windowsHide: true }); let o = ''; for (const s of [p.stdout, p.stderr]) s.on('data', d => { o += d; }); p.on('error', bad); p.on('close', code => ok({ code, out: o.trim() })); });
const system = (...p) => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', ...p); const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } }; const gone = d => fs.promises.rm(d, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 }).catch(() => {});

class Updates {
  // can: this copy may be changed (the finished program on Windows); otherwise the notice leads to the download page. extra: more arguments for swap.ps1, only for trying it out
  constructor({ data, version, folder, can, source = SOURCE, on = () => true, busy = () => 0, claude = null, cleaned = () => {}, tell = () => {}, extra = [], step = 2000 }) {
    Object.assign(this, { data, version, folder, can, source, on, busy, claude, cleaned, tell, extra, step }); this.file = path.join(data, 'update.json'); this.box = folder + '-update'; this.s = { state: 'none' }; this.release = null;
  }
  view() { return { ...this.s, now: this.version, can: this.can }; }
  set(s) { this.s = s; this.tell(this.view()); }
  save(o) { try { fs.writeFileSync(this.file, JSON.stringify(o, null, 2)); } catch { /* a full disk: only the word about it afterwards is missing */ } }
  start(first = 20000) { this.after(); const look = () => { this.tidy(); this.check().catch(() => {}); }; setTimeout(look, first).unref(); setInterval(look, 6 * HOUR).unref(); }

  // Asks GitHub. By itself it stays silent when that does not work; asked by hand it says why.
  async check() {
    if (!this.on() || ['getting', 'waiting', 'closing'].includes(this.s.state)) return this.view();
    const r = await fetch(this.source.ask, { headers: { 'User-Agent': 'Uniroof', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20000) }).catch(() => { throw new Error('GitHub could not be reached. Check the internet connection and try again.'); });
    if (!r.ok) throw new Error(`GitHub did not answer as expected (${r.status}). Try again later.`); const l = await r.json(); if (['getting', 'waiting', 'closing'].includes(this.s.state)) return this.view();
    if (l.draft || l.prerelease || !newer(l.tag_name, this.version)) { if (this.s.state !== 'done') this.set({ state: 'none' }); return this.view(); }
    const version = numbers(l.tag_name).join('.'); const file = (l.assets || []).find(a => a.name === `Uniroof-${version}-windows-x64.zip` && a.state === 'uploaded'); if (this.can && !file) return this.view(); // still being put there
    if (this.release?.version === version && this.s.version === version && this.s.state !== 'done') { this.release.file = file; return this.view(); }
    this.release = { version, file }; this.set({ state: this.can && this.kept() ? 'ready' : 'available', version, error: this.s.error }); return this.view();
  }
  get page() { const v = this.s.version; return numbers(v) ? `${PAGE}/tag/v${v}` : PAGE; }
  // What was fetched before and is whole: the folder with the new program.
  kept() { const m = read(path.join(this.box, 'fetched.json')); const { version, file } = this.release || {}; if (!m || !file || m.version !== version || m.digest !== file.digest) return null; const at = path.join(this.box, 'new', m.name); return fs.existsSync(path.join(at, 'Uniroof.exe')) ? at : null; }

  async get() {
    if (!this.can || !this.release || !['available', 'ready'].includes(this.s.state)) return; const { version, file } = this.release; const stop = this.stop = new AbortController(); this.set({ state: 'getting', version, mb: 0, of: Math.round(file.size / 1e6) });
    try {
      let at = this.kept(); if (!at) { await this.fetchZip(version, file, stop); at = this.kept(); if (!at) throw new Error('The download is not a whole Uniroof. Try again.'); }
      if (this.claude?.()) await new Program(this.data, path.join(at, 'resources', 'app')).fetch(mb => { if (!stop.signal.aborted) this.set({ state: 'getting', version, claude: true, mb }); }, { keep: true, signal: stop.signal });
      stop.signal.throwIfAborted(); this.set({ state: 'ready', version });
    } catch (e) { this.set({ state: 'available', version, error: stop.signal.aborted && !stop.why ? undefined : stop.why || e.message }); } finally { this.stop = null; }
  }
  async fetchZip(version, file, stop) {
    if (!String(file.browser_download_url).startsWith(this.source.files)) throw new Error('The new version does not lie where it should, so it was not fetched.');
    const sum = /^sha256:([0-9a-f]{64})$/.exec(file.digest || '')?.[1]; if (!sum) throw new Error('GitHub gives no checksum for the new version, so it was not fetched.');
    if (fs.existsSync(this.box)) { if (!fs.existsSync(path.join(this.box, 'made-by-uniroof.txt'))) throw new Error(`There is already a folder ${this.box}. Move it away and try again.`); fs.rmSync(this.box, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); }
    const { bavail, bsize } = fs.statfsSync(path.dirname(this.folder)); if (bavail * bsize < file.size * 6) throw new Error(`There is not enough room on the disk: ${Math.ceil(file.size * 6 / 1e9)} GB are needed.`);
    try { fs.mkdirSync(this.box); fs.writeFileSync(path.join(this.box, 'made-by-uniroof.txt'), 'A new version of Uniroof is fetched into this folder. Uniroof deletes it again.\n'); } catch { throw new Error(`Uniroof may not write into ${path.dirname(this.folder)}. Move Uniroof into a folder of your own, or get the new version from its page.`); }
    const zip = path.join(this.box, 'new.zip'); const out = fs.createWriteStream(zip); const failed = new Promise((_, bad) => out.once('error', bad)); failed.catch(() => {}); const hash = createHash('sha256'); let had = 0, shown = -1, idle; const alive = () => { clearTimeout(idle); idle = setTimeout(() => { stop.why = 'The download stopped. Check the internet connection and try again.'; stop.abort(); }, 60000); };
    try {
      alive(); const r = await fetch(file.browser_download_url, { headers: { 'User-Agent': 'Uniroof' }, signal: stop.signal }).catch(e => { if (stop.signal.aborted) throw e; throw new Error('The new version could not be fetched. Check the internet connection and try again.'); }); if (!r.ok) throw new Error(`The download did not start (${r.status}).`);
      for await (const b of r.body) { alive(); hash.update(b); had += b.length; if (had > file.size) break; if (!out.write(b)) await Promise.race([once(out, 'drain'), failed]); const mb = Math.round(had / 1e6); if (mb !== shown) this.set({ state: 'getting', version, mb: shown = mb, of: Math.round(file.size / 1e6) }); }
    } finally { clearTimeout(idle); await new Promise(ok => out.destroyed ? ok() : out.end(ok)); }
    if (had !== file.size || hash.digest('hex') !== sum) { fs.rmSync(zip, { force: true }); throw new Error('The download is not the file that was published, so it was thrown away. Try again.'); }
    this.set({ state: 'getting', version, unpack: true }); const to = path.join(this.box, 'new'); fs.mkdirSync(to); const t = await run(system('tar.exe'), ['-xf', zip, '-C', to]); stop.signal.throwIfAborted(); if (t.code) throw new Error('The new version could not be unpacked. ' + t.out.slice(-200)); fs.rmSync(zip, { force: true });
    const [name, ...more] = fs.readdirSync(to); const app = path.join(to, name || '', 'resources', 'app'); if (!name || more.length || read(path.join(app, 'package.json'))?.version !== version || ![path.join(to, name, 'files.sha256'), path.join(app, 'swap', 'swap.ps1')].every(f => fs.existsSync(f))) throw new Error('The new version cannot be put in place by itself. Get it from its page.');
    fs.writeFileSync(path.join(this.box, 'fetched.json'), JSON.stringify({ version, digest: file.digest, name }));
  }

  // Waits until nothing works any more; now: the user has said that the work may be stopped.
  async restart(now = false) {
    if (this.s.state === 'waiting') { if (now) this.force = true; return; } const at = this.s.state === 'ready' && this.kept(); if (!at) return; const { version } = this.s; this.force = !!now; let calm = 0;
    this.set({ state: 'waiting', version, chats: this.busy() });
    while (!this.force && calm < 2) { await new Promise(r => setTimeout(r, this.step)); if (this.s.state !== 'waiting') return; const n = this.busy(); calm = n ? 0 : calm + 1; if (n !== this.s.chats) this.set({ ...this.s, chats: n }); }
    this.set({ state: 'closing', version, chats: 0 }); let why; try { why = await this.swap(at, version); } catch (e) { why = e.message; }
    this.force = false; this.save({ ...read(this.file), pending: undefined }); const whole = !/new folder is not whole|list in the new folder/.test(why); if (!whole) await gone(this.box); this.set({ state: whole ? 'ready' : 'available', version, error: 'Uniroof could not be updated just now, and nothing was changed. ' + why }); // reached only when Uniroof was not closed
  }
  get closing() { return this.s.state === 'closing'; }
  async swap(at, version) {
    const list = createHash('sha256').update(fs.readFileSync(path.join(at, 'files.sha256'))).digest('hex'); this.save({ ...read(this.file), pending: { to: version, from: this.version, at: Date.now() } });
    const { out } = await run(system('WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(at, 'resources', 'app', 'swap', 'swap.ps1'), '-Folder', this.folder, '-New', at, '-List', list, '-Delay', '0', '-WaitMinutes', '5', '-Wake', ...this.extra]);
    const log = /^Started\. Log: (.+?)\s*$/m.exec(out)?.[1]; if (!log) return out.slice(-300) || 'The helper did not start.'; this.save({ ...read(this.file), pending: { to: version, from: this.version, at: Date.now(), log } });
    for (;;) { await new Promise(r => setTimeout(r, 1000)); let t = ''; try { t = fs.readFileSync(log, 'utf8'); } catch { /* being written */ } const m = /RESULT: (?:nothing changed: )?(.*)/.exec(t); if (m) return m[1]; const n = this.busy(); if (n !== this.s.chats) this.set({ ...this.s, chats: n }); }
  }
  cancel() { if (this.s.state === 'getting') this.stop?.abort(); else if (this.s.state === 'waiting') this.set({ state: 'ready', version: this.s.version }); }
  seen() { if (['done', 'none'].includes(this.s.state)) this.set({ state: 'none' }); }

  // At a start: did an update just happen?
  after() {
    const m = read(this.file); const p = m?.pending; if (!p) return; const stamp = p.log && path.basename(path.dirname(p.log)); let log = ''; try { log = fs.readFileSync(p.log, 'utf8'); } catch { /* none */ }
    const done = this.version === p.to; const old = STAMP.test(stamp || '') ? done ? [`${this.folder}-old-${stamp}`, `${this.data}-before-${stamp}`] : [`${this.folder}-failed-${stamp}`] : [];
    this.save({ clean: [...(m.clean || []), ...old.map(dir => ({ dir, at: Date.now() }))] });
    const back = /Going back to the old version: (.*)/.exec(log)?.[1]; if (done) this.set({ state: 'done', version: p.to }); else if (back) this.set({ state: 'none', error: `Version ${p.to} did not start properly, so ${this.version} runs again. Nothing was lost. (${back.trim()})` });
    if (!this.waits()) gone(this.box);
  }
  waits() { const m = read(path.join(this.box, 'fetched.json')); return !m || fs.existsSync(path.join(this.box, 'new', m.name || '-', 'Uniroof.exe')); } // true also for a folder that is not ours
  tidy() {
    const m = read(this.file); if (!m?.clean?.length || m.pending) return; const old = m.clean.filter(c => Date.now() - c.at > KEEP); if (!old.length) return; this.save({ ...m, clean: m.clean.filter(c => !old.includes(c)) });
    for (const { dir } of old) if ([this.folder + '-old-', this.folder + '-failed-', this.data + '-before-'].some(b => typeof dir === 'string' && dir.startsWith(b) && STAMP.test(dir.slice(b.length)))) gone(dir);
    this.cleaned();
  }
}
module.exports = { Updates, newer, PAGE };
