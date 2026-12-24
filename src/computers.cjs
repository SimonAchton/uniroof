'use strict';
// The user's other computers: which are paired, what a chat may do on them, and the same game test on several at once. The connection itself is computer.cjs.
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { Host, Remote, Worker, identity, find, addresses, level } = require('./computer.cjs');
const sleep = ms => new Promise(r => setTimeout(r, ms)); const HERE = 'this computer'; const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'test'; const cut = (s, n) => s.length > n ? '…' + s.slice(-n) : s;
const glob = g => new RegExp('^' + String(g).replace(/\\/g, '/').replace(/^\.\//, '').replace(/[.+^${}()|[\]]/g, '\\$&').replace(/\*\*\/|\*\*|\*|\?/g, m => m === '**/' ? '(?:.*/)?' : m === '**' ? '.*' : m === '*' ? '[^/]*' : '[^/]') + '$', 'i');
async function each(list, n, fn) { const todo = [...list]; await Promise.all(Array.from({ length: n }, async () => { while (todo.length) await fn(todo.shift()); })); }
// Frame rates a game wrote down: "60.2 fps", "FPS: 58", "frame rate 61", or a pattern of the test's own whose first group is the number.
function frames(text, own) {
  const l = []; const res = own ? [new RegExp(own, 'gi')] : [/(\d+(?:\.\d+)?)\s*fps\b/gi, /\b(?:fps|frame ?rate)\b[^\d\n]{0,12}(\d+(?:\.\d+)?)(?!\s*ms)/gi]; for (const re of res) for (const m of text.matchAll(re)) { const v = Number(m[1]); if (v > 0 && v < 2000) l.push(v); } if (!l.length) return null;
  l.sort((a, b) => a - b); return { average: Math.round(l.reduce((a, b) => a + b) / l.length * 10) / 10, low: Math.round(l[Math.floor(l.length * .01)] * 10) / 10, count: l.length };
}
// This computer, with the same questions and answers as a paired one, so a test can include it.
class Here {
  constructor(root) { this.w = new Worker(root); }
  async post(p, b = {}) { const w = this.w; return p === '/info' ? w.info() : p === '/run' ? w.run(b) : p === '/job' ? w.wait(b.id, b.wait) : p === '/stop' ? w.stop(b.id) : w.list(b.path); }
  screen() { return this.w.screen(); } async fetch(from, to) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(this.w.inside(from), to); } close() { this.w.stopAll(); }
}

class Computers {
  constructor(hub, dir, picture = b => ({ data: b, ext: '.png', type: 'image/png' })) {
    Object.assign(this, { hub, picture, dir: path.join(dir, 'computers') }); this.links = new Map(); this.seen = new Map(); this.jobs = new Map(); this.s = hub.store.data.settings.computers ||= {}; this.s.list ||= []; this.s.tests ||= {};
    hub.on('turn-end', (c, r) => { if (r.stopped) this.stopChat(c.id); }); hub.on('closed', id => this.stopChat(id));
  }
  get me() { return this._me ||= identity(this.dir); }
  tell() { this.hub.emit('event', { type: 'computers', state: this.state() }); }
  state() {
    const h = this.host; return { list: this.s.list.map(c => ({ ...c, ...this.seen.get(c.id), jobs: [...this.jobs.values()].filter(j => j.computer === c.id).map(j => ({ id: j.id, command: j.command })) })),
      host: { on: !!h, port: h?.port, error: this.hostError, code: h?.open?.text, until: h?.open?.until, addresses: h ? addresses().map(a => a.address) : [], folder: h?.worker.root, guests: h?.guests.map(g => ({ id: g.id, name: g.name, may: level(g.may), paused: h.paused.has(g.id) })) || [], views: h ? [...h.views].map(({ guest, name, kind, peek }) => ({ guest, name, kind, peek })) : [], asking: h ? [...h.asking.values()].map(({ id, name, guest, command, folder }) => ({ id, name, guest, command, folder })) : [], running: h?.worker.running().map(j => ({ ...j, by: h.guests.find(g => g.id === j.by)?.name })) || [] } };
  }

  // --- this computer, used by others -----------------------------------------------------------------------------
  async setHost(on) {
    this.s.host = !!on; this.hub.store.save(); this.hostError = null; if (!on) { this.host?.stop(); this.host = null; return this.tell(); } if (this.host) return;
    const h = new Host(this.dir, { root: process.env.UNIROOF_SHARED || path.join(os.homedir(), 'Uniroof Shared'), hooks: this.hooks, told: e => { this.tell(); if (e.type !== 'jobs' && e.type !== 'code') this.hub.emit('used', e); } });
    try { await h.start(process.env.UNIROOF_PORT === undefined ? undefined : Number(process.env.UNIROOF_PORT)); this.host = h; } catch (e) { h.stop(); this.hostError = e.code === 'EADDRINUSE' ? 'Another copy of Uniroof on this computer already does this.' : e.message; } this.tell();
  }
  code() { if (!this.host) throw new Error('Turn on "Let other computers use this one" first.'); this.host.offer(); this.tell(); }

  allow(job, yes, always) { const h = this.host; const a = h?.asking.get(job); if (!a) return; if (yes && always) { const g = h.guests.find(g => g.id === a.guest); h.set(a.guest, { ...level(g.may), run: 'on' }); } h.answer(job, yes); }

  // --- the others, used by this one ------------------------------------------------------------------------------
  get(id) { const c = this.s.list.find(c => c.id === id); if (!c) throw new Error('That computer is no longer paired.'); return c; }
  link(c) { let l = this.links.get(c.id); if (!l || l.address !== c.address || l.port !== c.port) { l?.close(); l = new Remote(this.me, c); this.links.set(c.id, l); } return l; }
  // Asks a paired computer; when it moved to another address it is looked for on the network once.
  async on(c, fn) {
    try { return await fn(this.link(c)); } catch (e) {
      if (!['away', 'other'].includes(e.code)) throw e; const now = (await find()).find(x => x.id === c.id); if (!now || now.address === c.address && now.port === c.port) { this.seen.set(c.id, { ...this.seen.get(c.id), online: false }); this.tell(); throw e; }
      Object.assign(c, { address: now.address, port: now.port }); this.hub.store.save(); return fn(this.link(c));
    }
  }
  async look(c) { try { const info = await this.on(c, l => l.post('/info')); this.seen.set(c.id, { online: true, info }); } catch (e) { this.seen.set(c.id, { ...this.seen.get(c.id), online: false, error: e.message }); } return this.seen.get(c.id); }
  async refresh() { await Promise.all(this.s.list.map(c => this.look(c))); this.tell(); }
  async around() { const mine = this.me.id; return (await find()).filter(x => x.id !== mine && !this.s.list.some(c => c.id === x.id)); }
  async pair(to, code) {
    const m = /^\s*([\w.-]+)(?::(\d+))?\s*$/.exec(to.address || ''); if (!m) throw new Error('Type the address shown on the other computer, for example 192.168.1.20.'); const r = new Remote(this.me, { address: m[1], port: Number(to.port || m[2]) || undefined });
    try { const p = await r.pair(code, os.hostname().replace(/\.local$/, '')); let name = p.name; for (let n = 2; this.s.list.some(c => c.id !== p.id && c.name.toLowerCase() === name.toLowerCase()); n++) name = `${p.name} ${n}`; this.s.list = [...this.s.list.filter(c => c.id !== p.id), { ...p, name, trust: 'ask' }]; this.hub.store.save(); await this.look(this.get(p.id)); this.tell(); } finally { r.close(); }
  }
  set(id, patch) { const c = this.get(id); if ('name' in patch) { const n = String(patch.name).trim().slice(0, 40); if (!n) return; if (n.toLowerCase() === HERE || this.s.list.some(x => x !== c && x.name.toLowerCase() === n.toLowerCase())) throw new Error('That name is already used.'); c.name = n; } if ('trust' in patch) c.trust = patch.trust === 'always' ? 'always' : 'ask'; this.hub.store.save(); this.tell(); }
  async remove(id) { const c = this.get(id); for (const j of this.jobs.values()) if (j.computer === id) j.quiet = true; this.link(c).post('/bye', {}, { ms: 4000 }).catch(() => {}).finally(() => { this.links.get(id)?.close(); this.links.delete(id); }); this.s.list = this.s.list.filter(x => x !== c); this.seen.delete(id); this.hub.store.save(); this.tell(); }

  // --- for the chats ---------------------------------------------------------------------------------------------
  find(ref) { const r = String(ref).trim().toLowerCase(); const l = this.s.list.filter(c => c.id === r || c.name.toLowerCase() === r); if (l.length !== 1) throw new Error(`No paired computer is called "${ref}". ${this.s.list.length ? 'Paired: ' + this.s.list.map(c => c.name).join(', ') + '.' : 'None is paired yet: the user does that under Usage, Computers.'}`); return l[0]; }
  async may(chat, c, title, detail) { // c: a paired computer, or null for this one
    if (chat.mode === 'plan') throw new Error('This chat is in plan mode, so nothing may run on other computers yet.'); const id = c?.id || 'here'; if (chat.mode === 'full' || c?.trust === 'always' || chat.computers?.includes(id)) return;
    const { NAMES } = require('./hub.cjs'); const a = await this.hub.ask(chat.id, { ask: 'permission', title: `${NAMES[chat.provider]} wants to ${title}`, reason: c ? `${c.name} is another of your computers. "Allow in this chat" covers everything this chat does there.` : undefined, detail, always: true }); if (!a || !['allow', 'always'].includes(a.decision)) throw new Error('The user did not allow this. Do not try another way.');
    if (a.decision === 'always') { chat.computers = [...(chat.computers || []), id]; this.hub.changed(chat); }
  }
  // Files on this side: only in the folders the chat works in.
  mine(chat, p) {
    const full = path.resolve(chat.cwd, String(p)); let real = full; while (!fs.existsSync(real)) { const up = path.dirname(real); if (up === real) break; real = up; } real = fs.existsSync(real) ? fs.realpathSync.native(real) : real;
    const ok = [chat.cwd, ...this.hub.dirs(chat)].some(d => { let r = path.resolve(d); try { r = fs.realpathSync.native(r); } catch { return false; } const x = path.relative(r, real); return !x || !x.startsWith('..') && !path.isAbsolute(x); }); if (!ok) throw new Error('Only files in the folders this chat works in can be copied.'); return full;
  }
  async copy(link, from, to, seen = () => {}) { // sends what is new or changed; removes nothing
    if (!fs.existsSync(from)) throw new Error(`There is no ${from}.`); if (fs.statSync(from).isFile()) { await link.send(from, to); return { sent: 1, same: 0, bytes: fs.statSync(from).size }; }
    const all = new Worker(from).list('.').filter(f => !/(^|\/)\.git\//.test(f.path)); const there = new Map((await link.post('/list', { path: to })).map(f => [f.path, f])); const todo = all.filter(f => { const t = there.get(f.path); return !t || t.size !== f.size || Math.abs(t.time - f.time) > 2000; }); let bytes = 0;
    await each(todo, 4, async f => { await link.send(path.join(from, f.path), `${to}/${f.path}`); bytes += f.size; seen(bytes); }); return { sent: todo.length, same: all.length - todo.length, bytes };
  }
  report(name, j) { const u = j.use || {}; return `${j.waiting ? `Not started yet: somebody at ${name} has to allow it there first (job ${j.id}).` : j.state === 'running' ? `Still running on ${name} after ${j.seconds} s (job ${j.id}).` : j.state === 'done' ? `Finished on ${name} after ${j.seconds} s with exit code ${j.exit}.` : `Ended on ${name} after ${j.seconds} s: ${j.state}.`}${u.cpu != null ? ` Whole computer meanwhile: processor ${u.cpu}% on average, memory up to ${u.memoryGB} GB${u.gpu != null ? `, graphics ${u.gpu}%` : ''}.` : ''}\n\nOutput:\n${cut(j.out.trim(), 20000) || '(none)'}`; }
  // Waits for a command however long it takes, through short breaks in the network.
  async until(link, id, ms = Infinity) { const end = Date.now() + ms; let bad = 0; for (;;) { try { const j = await link.post('/job', { id, wait: Math.max(0, Math.min(20000, end - Date.now())) }); bad = 0; if (j.state !== 'running' || Date.now() >= end) return j; } catch (e) { if (e.status || ++bad > 5) throw e; await sleep(3000); } } }
  later(chat, name, depth, by, work) { work.then(t => t && this.hub.arrive(chat.id, { title: name, depth, by, ...t }), e => this.hub.arrive(chat.id, { title: name, depth, by, text: `It stopped: ${e.message}` })).catch(() => {}); }
  stopChat(id) { for (const j of this.jobs.values()) if (j.chat === id) { j.quiet = true; j.stop(); } }
  async stop(computer, id) { const j = [...this.jobs.values()].find(j => j.computer === computer && j.id === id); if (j) await j.stop(); }
  track(chat, computer, link, j) { const key = `${computer}:${j.id}`; const t = { chat: chat.id, computer, id: j.id, command: j.command, stop: () => link.post('/stop', { id: j.id }).catch(() => {}) }; this.jobs.set(key, t); this.tell(); t.end = () => { if (this.jobs.delete(key)) this.tell(); }; return t; }

  async tool(chat, name, a) {
    const depth = (this.hub.state(chat.id).turn?.job.depth ?? 0) + 1, by = this.hub.state(chat.id).turn?.job.from;
    if (name === 'list') { await this.refresh(); return JSON.stringify({ computers: this.s.list.map(c => { const s = this.seen.get(c.id); return { name: c.name, ...(s.online ? s.info : { reachable: false, last_known: s.info?.system }) }; }), this_computer: { ...(await (this.here ||= new Worker(this.dir)).info()), folder: undefined, running: undefined } }, null, 1); }
    if (name === 'test') return this.test(chat, a, depth, by); const c = this.find(a.computer);
    if (name === 'run') {
      await this.may(chat, c, `run a command on ${c.name}`, `${a.command}${a.folder ? `\n\nIn: ${a.folder}` : ''}`); const seconds = a.seconds || 600; const j = await this.on(c, l => l.post('/run', { command: a.command, folder: a.folder, seconds })); const link = this.link(c); const t = this.track(chat, c.id, link, j);
      let r; try { r = await this.until(link, j.id, 45000); } catch (e) { t.end(); throw e; } if (r.state !== 'running') { t.end(); return this.report(c.name, r); }
      this.later(chat, c.name, depth, by, this.until(link, j.id).then(r => t.quiet ? null : { text: `$ ${a.command}\n\n${this.report(c.name, r)}` }).finally(t.end)); return `${this.report(c.name, r)}\n\nThe rest arrives here as a new message when it ends, at the latest ${seconds} s after its start${r.waiting ? ', or when nobody there allows it within ten minutes' : ''}. Do other work or end your turn; do not wait for it.`;
    }
    if (name === 'check') return this.report(c.name, await this.on(c, l => l.post('/job', { id: a.job })));
    if (name === 'stop') { await this.on(c, l => l.post('/stop', { id: a.job })); return 'Stopped.'; }
    if (name === 'send') { const from = this.mine(chat, a.from); const to = String(a.to || path.basename(from)).replace(/\\/g, '/'); await this.may(chat, c, `copy files to ${c.name}`, `${from}\n→ ${to} in its shared folder`); const r = await this.on(c, l => this.copy(l, from, to)); return `Copied ${r.sent} file${r.sent === 1 ? '' : 's'} (${(r.bytes / 1e6).toFixed(1)} MB) to ${to} on ${c.name}; ${r.same} were already the same.`; }
    if (name === 'fetch') {
      const to = this.mine(chat, a.to || path.basename(a.from)); await this.may(chat, c, `copy files from ${c.name}`, `${a.from} in its shared folder\n→ ${to}`); return this.on(c, async l => { const all = await l.post('/list', { path: a.from }); if (!all.length) throw new Error(`There is nothing at ${a.from} on ${c.name}.`); await each(all, 4, f => l.fetch(f.path ? `${a.from}/${f.path}` : a.from, this.under(to, f.path), f.time)); return `Copied ${all.length} file${all.length === 1 ? '' : 's'} to ${to}.`; });
    }
    if (name === 'screen') { await this.may(chat, c, `see the screen of ${c.name}`); const p = this.picture(await this.on(c, l => l.screen())); return { image: p.data.toString('base64'), type: p.type }; }
  }
  under(dir, rel) { if (!rel) return dir; const f = path.resolve(dir, rel); if (/[:\0]/.test(rel) || !f.startsWith(path.resolve(dir) + path.sep)) throw new Error('A file with an unusable name was left out.'); return f; }

  // --- the same test on several computers ------------------------------------------------------------------------
  async test(chat, a, depth, by) {
    const key = path.resolve(chat.cwd).toLowerCase(); const saved = this.s.tests[key]?.[slug(a.name)]; const given = Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined)); const t = { seconds: 60, pictures: [], collect: [], ...saved, ...given }; if (!t.start) throw new Error('Say how the game starts (start). It is remembered under this name for the next time.'); if (t.frame_rate) try { new RegExp(t.frame_rate); } catch { throw new Error('frame_rate is not a valid pattern.'); }
    const folder = t.folder ? this.mine(chat, t.folder) : null; if (folder && !fs.existsSync(folder)) throw new Error(`There is no ${folder}.`); if (folder && !fs.statSync(folder).isDirectory()) throw new Error('folder must be a folder.');
    let who = t.computers; if (!who?.length) { await this.refresh(); who = [HERE, ...this.s.list.filter(c => this.seen.get(c.id)?.online).map(c => c.name)]; } const on = [...new Set(who.map(w => String(w).trim().toLowerCase() === HERE ? null : this.find(w)))];
    const cmd = c => (c && this.seen.get(c.id)?.info?.platform === 'darwin' && t.start_mac) || t.start; for (const c of on) if (c) { const s = await this.look(c); if (!s.online) throw new Error(`${c.name} cannot be reached: ${s.error}`); }
    for (const c of on) await this.may(chat, c, `test "${t.name}" on ${c?.name || HERE}`, `${folder && c ? `Copies ${folder} there (only what changed)\n` : ''}${cmd(c)}\nRuns up to ${t.seconds} s${t.pictures.length ? `, pictures of the screen after ${t.pictures.join(', ')} s` : ''}${t.collect.length ? `\nBrings back ${t.collect.join(', ')}` : ''}`);
    (this.s.tests[key] ||= {})[slug(t.name)] = t; this.hub.store.save(); const out = path.join(this.dir, 'tests', `${slug(t.name)}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}`); const group = { quiet: false };
    this.later(chat, `Test "${t.name}"`, depth, by, Promise.all(on.map(c => this.one(chat, c, t, cmd(c), folder, path.join(out, slug(c?.name || HERE)), group).catch(e => ({ name: c?.name || HERE, error: e.message })))).then(l => group.quiet ? null : this.compare(t, l, out)));
    return `Started on ${on.map(c => c?.name || HERE).join(', ')}. The comparison arrives here as a new message when all have ended. End your turn when you have nothing else to do.`;
  }
  async one(chat, c, t, command, folder, out, group) {
    const name = c?.name || HERE; const link = c ? this.link(c) : new Here(folder || chat.cwd); const base = c && folder ? `tests/${slug(t.name)}` : '.'; const wait = { chat: chat.id, computer: c?.id || 'here', id: slug(t.name) + Math.random(), command: `Test "${t.name}": copying`, stop: () => { group.quiet = true; } }; this.jobs.set(wait, wait); this.tell();
    try {
      const copied = c && folder ? await this.copy(link, folder, base) : null; if (group.quiet || wait.quiet) { group.quiet = true; return { name }; } const before = new Map((t.collect.length ? await link.post('/list', { path: base }) : []).map(f => [f.path, `${f.size} ${f.time}`])); const info = await link.post('/info');
      const j = await link.post('/run', { command, folder: base, seconds: t.seconds }); const k = this.track(chat, c?.id || 'here', link, j); this.jobs.delete(wait); let ended = false; if (j.waiting) { this.tell(); for (;;) { const x = await link.post('/job', { id: j.id, wait: 1000 }); if (x.state !== 'running' || !x.waiting) break; } } const start = Date.now(); const shots = []; let noShot;
      const pictures = (async () => { for (const s of [...t.pictures].sort((x, y) => x - y).slice(0, 10)) { while (!ended && Date.now() < start + s * 1000) await sleep(200); if (ended) break; try { const p = this.picture(await link.screen()); fs.mkdirSync(out, { recursive: true }); const f = path.join(out, `after-${s}s${p.ext}`); fs.writeFileSync(f, p.data); shots.push(f); } catch (e) { noShot = e.message; } } })();
      let r; try { r = await this.until(link, j.id); } finally { ended = true; k.end(); } if (k.quiet) { group.quiet = true; return { name }; } if (r.exit == null && /^not allowed/.test(r.state)) throw new Error('it was not allowed by the person at that computer.'); await pictures; const files = []; let text = r.out;
      if (t.collect.length) { const res = t.collect.map(glob); for (const f of (await link.post('/list', { path: base })).filter(f => before.get(f.path) !== `${f.size} ${f.time}` && res.some(x => x.test(f.path))).slice(0, 50)) { if (f.size > 200e6) continue; const to = this.under(path.join(out, 'files'), f.path); await link.fetch(base === '.' ? f.path : `${base}/${f.path}`, to, f.time); files.push(to); if (f.size < 20e6 && /\.(log|txt|csv|json)$/i.test(f.path)) text += '\n' + fs.readFileSync(to, 'utf8'); } }
      fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, 'output.txt'), r.out); return { name, info, r, shots, files, copied, noShot, fps: frames(text, t.frame_rate) };
    } finally { this.jobs.delete(wait); if (!c) link.close(); this.tell(); }
  }
  compare(t, l, out) {
    const cell = v => String(v ?? '–').replace(/\|/g, '/').replace(/\s+/g, ' ').slice(0, 90); const pc = v => v == null ? '–' : `${v}%`; const ended = r => r.state === 'time is up' ? `ran all ${t.seconds} s` : r.state === 'done' ? r.exit === 0 ? `ended by itself after ${r.seconds} s` : `**stopped with code ${r.exit}** after ${r.seconds} s` : `${r.state} after ${r.seconds} s`;
    const rows = l.map(x => x.error ? [x.name, `**did not run**: ${x.error}`, '–', '–', '–', '–', '–', '–'] : [x.name, ended(x.r), x.fps ? `${x.fps.average}, lowest ${x.fps.low}` : 'not written by the game', pc(x.r.use.cpu), pc(x.r.use.gpu), `${x.r.use.memoryGB || '–'} of ${x.info.memoryGB} GB`, x.info.gpu, x.info.system]);
    const table = [['Computer', 'Result', 'Frames per second', 'Processor', 'Graphics', 'Memory, highest', 'Graphics card', 'System'], Array(8).fill('---'), ...rows].map(r => `| ${r.map(cell).join(' | ')} |`).join('\n'); const shots = l.flatMap(x => (x.shots || []).map(p => ({ path: p, name: `${x.name}, ${path.basename(p)}` })));
    const more = l.filter(x => !x.error).map(x => [`### ${x.name}`, x.copied && `Copied ${x.copied.sent} files, ${x.copied.same} were already there.`, x.noShot && `No picture of the screen: ${x.noShot}`, x.files.length && `Files: ${x.files.map(f => path.relative(out, f)).join(', ')}`, x.r.out.trim() && '```\n' + cut(x.r.out.trim(), 2500) + '\n```'].filter(Boolean).join('\n')).join('\n\n');
    return { text: `${table}\n\nProcessor, graphics and memory are for the whole computer while the test ran. Everything collected is in ${out}\n\n${more}`, files: shots.slice(0, 8) };
  }
  async quit() { this.host?.stop(); const l = [...this.jobs.values()]; for (const j of l) j.quiet = true; await Promise.race([Promise.all(l.map(j => j.stop())), sleep(1500)]); }
}
module.exports = { Computers, frames, glob };
