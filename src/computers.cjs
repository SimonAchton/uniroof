'use strict';
// The user's other computers: which are paired, what a chat may do on them, and the same game test on several at once. The connection itself is computer.cjs.
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { Host, Remote, Worker, identity, find, addresses, level, T, broken, fail, whole } = require('./computer.cjs');
const sleep = ms => new Promise(r => setTimeout(r, ms)); const HERE = 'this computer'; const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'test'; const cut = (s, n) => s.length > n ? '…' + s.slice(-n) : s;
const glob = g => new RegExp('^' + String(g).replace(/\\/g, '/').replace(/^\.\//, '').replace(/[.+^${}()|[\]]/g, '\\$&').replace(/\*\*\/|\*\*|\*|\?/g, m => m === '**/' ? '(?:.*/)?' : m === '**' ? '.*' : m === '*' ? '[^/]*' : '[^/]') + '$', 'i');
async function each(list, n, fn) { const todo = [...list]; await Promise.all(Array.from({ length: n }, async () => { while (todo.length) try { await fn(todo.shift()); } catch (e) { todo.length = 0; throw e; } })); }
// Frame rates a game wrote down: "60.2 fps", "FPS: 58", "frame rate 61", or a pattern of the test's own whose first group is the number.
function frames(text, own) {
  const l = []; const res = own ? [new RegExp(own, 'gi')] : [/(\d+(?:\.\d+)?)\s*fps\b/gi, /\b(?:fps|frame ?rate)\b[^\d\n]{0,12}(\d+(?:\.\d+)?)(?!\s*ms)/gi]; for (const re of res) for (const m of text.matchAll(re)) { const v = Number(m[1]); if (v > 0 && v < 2000) l.push(v); } if (!l.length) return null;
  l.sort((a, b) => a - b); return { average: Math.round(l.reduce((a, b) => a + b) / l.length * 10) / 10, low: Math.round(l[Math.floor(l.length * .01)] * 10) / 10, count: l.length };
}
// What becomes of a command on another computer. Each state is saved before the step after it, and a restart of Uniroof here never starts anything:
//   prepared  written down, has not left       after a restart: the chat is told that it was not started
//   sent      may have arrived                 that computer is asked by its key; if it does not know it, it is barred there and the chat is told
//   running   that computer gave its number    its end is waited for
//   ended     its result is here               the result is given to the chat
//   queued    it waits in the chat             the same again; the chat takes each result only once
//   taken     the chat has read it             it is no longer in the list
const STATES = ['prepared', 'sent', 'running', 'ended', 'queued']; const there = t => t.state === 'sent' || t.state === 'running', over = t => t.state === 'ended' || t.state === 'queued';
// A saved command, checked before anything is done with it.
const sound = t => !!t && typeof t === 'object' && /^[\w-]{8,64}$/.test(t.key) && ['key', 'chat', 'computer', 'command'].every(k => typeof t[k] === 'string') && ['asked', 'until', 'seconds'].every(k => Number.isFinite(t[k])) && STATES.includes(t.state) && ['id', 'folder', 'text'].every(k => t[k] == null || typeof t[k] === 'string') && (t.depth == null || Number.isFinite(t.depth)) && (t.by == null || typeof t.by === 'object');
// The saved list. Each command has its own line, so that one that is damaged does not take the others with it.
function saved(text) {
  let l, broken; try { l = JSON.parse(text); } catch { /* line by line */ } const bad = [];
  if (!Array.isArray(l)) { broken = true; l = []; for (const x of text.split('\n').map(x => x.trim().replace(/,$/, ''))) if (x && x !== '[' && x !== ']') try { l.push(JSON.parse(x)); } catch { bad.push(x); } }
  for (const x of l) if (!sound(x)) bad.push(JSON.stringify(x)); return { list: l.filter(sound), bad, damaged: broken || bad.length > 0 };
}
// This computer, with the same questions and answers as a paired one, so a test can include it.
class Here {
  constructor(root) { this.w = new Worker(root); }
  async post(p, b = {}) { const w = this.w; return p === '/info' ? w.info() : p === '/run' ? w.run(b) : p === '/job' ? w.wait(b.id, b.wait) : p === '/stop' ? w.stop(b.id) : w.list(b.path); }
  steady(fn) { return fn(); }
  screen() { return this.w.screen(); } async fetch(from, to) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(this.w.inside(from), to); } close() { this.w.stopAll(); }
}

class Computers {
  constructor(hub, dir, picture = b => ({ data: b, ext: '.png', type: 'image/png' })) {
    Object.assign(this, { hub, picture, dir: path.join(dir, 'computers') }); this.links = new Map(); this.seen = new Map(); this.jobs = new Map(); this.copies = new Set(); this.seeks = new Map(); this.file = path.join(this.dir, 'jobs.json'); this.troubles = {}; this.s = hub.store.data.settings.computers ||= {}; this.s.list ||= []; this.s.tests ||= {};
    hub.on('turn-end', (c, r) => { if (r.stopped) this.stopChat(c.id); }); hub.on('closed', id => this.stopChat(id, true));
  }
  get me() { return this._me ||= identity(this.dir); }
  tell() { this.hub.emit('event', { type: 'computers', state: this.state() }); }
  // Something the user has to know, shown in the window with the computers and once as a short message. No text: it is over.
  trouble(kind, text) { if ((this.troubles[kind] || '') === (text || '')) return; if (text) { this.troubles[kind] = text; console.error(text); this.hub.emit('event', { type: 'used', text: text.replace(/\.$/, '') }); } else delete this.troubles[kind]; this.tell(); }
  state() {
    const h = this.host; return { trouble: Object.values(this.troubles).join(' ') || undefined, goOn: this.s.quit === 'go on', list: this.s.list.map(c => ({ ...c, ...this.seen.get(c.id), jobs: [...this.jobs.values()].filter(j => j.computer === c.id && j.state !== 'queued').map(j => ({ id: j.id || j.name, command: j.command, note: j.link && (j.halted === false ? 'Not sure that it was stopped: it may still run there' : j.ends ? 'Stopping' : !j.id ? j.link.down ? 'Not started yet: the line is down, Uniroof keeps trying' : 'Starting' : j.link.down ? 'The line is down; it goes on there' : undefined) })) })),
      host: { on: !!h, port: h?.port, error: this.hostError, code: h?.open?.text, until: h?.open?.until, addresses: h ? addresses().map(a => a.address) : [], folder: h?.worker.root, guests: h?.guests.map(g => ({ id: g.id, name: g.name, may: level(g.may), approve: h.approves(g.id), paused: h.paused.has(g.id) })) || [], views: h ? [...h.views].map(({ guest, name, kind, peek }) => ({ guest, name, kind, peek })) : [], asking: h ? [...h.asking.values()].map(({ id, name, guest, command, folder }) => ({ id, name, guest, command, folder })) : [], running: h?.worker.running().map(j => ({ ...j, by: h.guests.find(g => g.id === j.by)?.name })) || [] } };
  }

  // --- this computer, used by others -----------------------------------------------------------------------------
  async setHost(on) {
    this.s.host = !!on; this.hub.store.save(); this.hostError = null; if (!on) { this.host?.stop(); this.host = null; return this.tell(); } if (this.host) return;
    const h = new Host(this.dir, { root: process.env.UNIROOF_SHARED || path.join(os.homedir(), 'Uniroof Shared'), hooks: this.hooks, answered: o => this.hub.log?.(o), told: e => { this.tell(); if (e.type !== 'jobs' && e.type !== 'code') this.hub.emit('used', e); } });
    try { await h.start(process.env.UNIROOF_PORT === undefined ? undefined : Number(process.env.UNIROOF_PORT)); this.host = h; } catch (e) { h.stop(); this.hostError = e.code === 'EADDRINUSE' ? 'Another copy of Uniroof on this computer already does this.' : e.message; } this.tell();
  }
  code() { if (!this.host) throw new Error('Turn on "Let other computers use this one" first.'); this.host.offer(); this.tell(); }

  allow(job, yes, always, who) { const h = this.host; const a = h?.asking.get(job); if (!a) return; if (yes && always) { const g = h.guests.find(g => g.id === a.guest); h.set(a.guest, { ...level(g.may), run: 'on' }); } h.answer(job, yes, { ...who, ...(yes && always ? { always: true } : {}) }); }

  // --- the others, used by this one ------------------------------------------------------------------------------
  get(id) { const c = this.s.list.find(c => c.id === id); if (!c) throw new Error('That computer is no longer paired.'); return c; }
  link(c) {
    let l = this.links.get(c.id); if (!this.s.list.includes(c)) throw new Error(`${c.name} is no longer paired with this computer.`); if (l) { Object.assign(l, { address: c.address, port: c.port || l.port, name: c.name }); return l; } l = new Remote(this.me, c); l.name = c.name; this.links.set(c.id, l);
    l.lost = () => this.seek(c); l.back = () => { this.seen.set(c.id, { ...this.seen.get(c.id), online: true }); this.tell(); }; return l;
  }
  // Looks on the network whether a computer has another address now: with a cable and Wi-Fi it can have two. One is only taken when that computer
  // really answers there, so the address kept is always the one that worked last. soft: not more than every 20 s, for things that are tried again and again.
  seek(c, soft = true) {
    const s = this.seeks.get(c.id); if (s && (s.busy || soft && Date.now() - s.at < 20000)) return s.busy ? s.p : Promise.resolve(false); const n = { busy: true }; this.seeks.set(c.id, n);
    return n.p = (async () => {
      const now = (await find()).find(x => x.id === c.id); if (!this.s.list.includes(c)) return false; let to; for (const a of now?.all || []) if (!to && !(a.address === c.address && a.port === c.port) && await this.there(c, a)) to = a; if (!this.s.list.includes(c)) return false;
      if (!to) { this.seen.set(c.id, { ...this.seen.get(c.id), online: false }); this.tell(); return false; }
      Object.assign(c, to); this.link(c); this.hub.store.save(); return true;
    })().catch(() => false).finally(() => { n.busy = false; n.at = Date.now(); });
  }
  async there(c, a) { const r = new Remote(this.me, { ...a, id: c.id }); try { await r.post('/info', {}, { ms: 5000 }).catch(() => {}); return r.seen === c.id; } finally { r.close(); } }
  // Asks a paired computer; when it moved to another address it is looked for on the network once.
  async on(c, fn) { try { return await fn(this.link(c)); } catch (e) { if (!['away', 'other'].includes(e.code) || !await this.seek(c, false)) throw e; return fn(this.link(c)); } }
  // The same through a short gap in the line. Only for what may be asked twice.
  near(c, fn, o) { const l = this.link(c); return l.steady(() => fn(l), o); }
  // One that was there a moment ago gets a minute; one that has been off is asked once, so that nobody waits for it.
  async look(c) { try { const info = await (this.seen.get(c.id)?.online ? this.near : this.on).call(this, c, l => l.post('/info')); this.seen.set(c.id, { online: true, info }); } catch (e) { this.seen.set(c.id, { ...this.seen.get(c.id), online: false, error: e.message }); } return this.seen.get(c.id); }
  async refresh() { await Promise.all(this.s.list.map(c => this.look(c))); this.tell(); }
  async around() { const mine = this.me.id; return (await find()).filter(x => x.id !== mine && !this.s.list.some(c => c.id === x.id)); }
  async pair(to, code) {
    const m = /^\s*([\w.-]+)(?::(\d+))?\s*$/.exec(to.address || ''); if (!m) throw new Error('Type the address shown on the other computer, for example 192.168.1.20.'); const r = new Remote(this.me, { address: m[1], port: Number(to.port || m[2]) || undefined });
    try { const p = await r.pair(code, os.hostname().replace(/\.local$/, '')); let name = p.name; for (let n = 2; this.s.list.some(c => c.id !== p.id && c.name.toLowerCase() === name.toLowerCase()); n++) name = `${p.name} ${n}`; this.s.list = [...this.s.list.filter(c => c.id !== p.id), { ...p, name, trust: 'ask' }]; this.hub.store.save(); await this.look(this.get(p.id)); this.tell(); } finally { r.close(); }
  }
  set(id, patch) { const c = this.get(id); if ('name' in patch) { const n = String(patch.name).trim().slice(0, 40); if (!n) return; if (n.toLowerCase() === HERE || this.s.list.some(x => x !== c && x.name.toLowerCase() === n.toLowerCase())) throw new Error('That name is already used.'); c.name = n; } if ('trust' in patch) c.trust = patch.trust === 'always' ? 'always' : 'ask'; this.hub.store.save(); this.tell(); }
  // Goodbye ends there what this computer started. What has not been sent yet is not sent any more.
  async remove(id) { const c = this.get(id); const bye = this.link(c).post('/bye', {}, { ms: 4000 }).then(() => true, () => false); for (const j of this.jobs.values()) if (over(j)) continue; else if (j.computer === id && j.key) { j.quiet = j.ends = true; if (there(j)) { j.halted = undefined; j.halting = bye.then(ok => { j.halted = ok; }); } } else if (j.computer === id) j.stop(); this.keep(); bye.finally(() => { this.links.get(id)?.close(); this.links.delete(id); }); this.s.list = this.s.list.filter(x => x !== c); this.seen.delete(id); this.hub.store.save(); this.tell(); }

  // --- for the chats ---------------------------------------------------------------------------------------------
  find(ref) { const r = String(ref).trim().toLowerCase(); const l = this.s.list.filter(c => c.id === r || c.name.toLowerCase() === r); if (l.length !== 1) throw new Error(`No paired computer is called "${ref}". ${this.s.list.length ? 'Paired: ' + this.s.list.map(c => c.name).join(', ') + '.' : 'None is paired yet: the user does that under Usage, Computers.'}`); return l[0]; }
  async may(chat, c, title, detail) { // c: a paired computer, or null for this one
    if (chat.mode === 'plan') throw new Error('This chat is in plan mode, so nothing may run on other computers yet.'); const id = c?.id || 'here'; if (chat.mode === 'full') return; const rule = c?.trust === 'always' ? `${c.name} may be used without asking` : chat.computers?.includes(id) ? `allowed earlier for the whole chat: ${c?.name || 'this computer'}` : null; if (rule) return this.hub.ruled?.(chat, title, rule);
    const { NAMES } = require('./hub.cjs'); const a = await this.hub.ask(chat.id, { ask: 'permission', title: `${NAMES[chat.provider]} wants to ${title}`, reason: c ? `${c.name} is another of your computers. "Allow in this chat" covers everything this chat does there.` : undefined, detail, always: true }); if (!a || !['allow', 'always'].includes(a.decision)) throw new Error('The user did not allow this. Do not try another way.');
    if (a.decision === 'always') { chat.computers = [...(chat.computers || []), id]; this.hub.changed(chat); }
  }
  // Files on this side: only in the folders the chat works in.
  mine(chat, p) {
    const full = path.resolve(chat.cwd, String(p)); let real = full; while (!fs.existsSync(real)) { const up = path.dirname(real); if (up === real) break; real = up; } real = fs.existsSync(real) ? fs.realpathSync.native(real) : real;
    const ok = [chat.cwd, ...this.hub.dirs(chat)].some(d => { let r = path.resolve(d); try { r = fs.realpathSync.native(r); } catch { return false; } const x = path.relative(r, real); return !x || !x.startsWith('..') && !path.isAbsolute(x); }); if (!ok) throw new Error('Only files in the folders this chat works in can be copied.'); return full;
  }
  async copy(link, from, to, on) { // sends what is new or changed; removes nothing. on: whether it is still wanted
    if (!fs.existsSync(from)) throw new Error(`There is no ${from}.`); if (fs.statSync(from).isFile()) { await link.send(from, to, undefined, on); return { sent: 1, same: 0, bytes: fs.statSync(from).size }; }
    const all = (await new Worker(from).list('.')).filter(f => !/(^|\/)\.git\//.test(f.path)); const there = new Map((await link.steady(() => link.post('/list', { path: to }), { over: w => w > T.meet })).map(f => [f.path, f])); const todo = all.filter(f => { const t = there.get(f.path); return !t || t.size !== f.size || Math.abs(t.time - f.time) > 2000; }); let bytes = 0;
    await each(todo, 4, async f => { if (on && !on()) throw new Error('It was stopped.'); await link.send(path.join(from, f.path), `${to}/${f.path}`, undefined, on); bytes += f.size; }); return { sent: todo.length, same: all.length - todo.length, bytes };
  }
  // A copy for a chat: ends with its turn, and says what to do when the line was gone for too long.
  async copying(chat, c, fn) {
    const g = { chat: chat.id, on: true }; this.copies.add(g); try { return await fn(this.link(c), () => g.on); } catch (e) { if (!g.on) throw new Error('It was stopped.'); if (!broken(e)) throw e; throw new Error(`The line to ${c.name} was gone for too long, so the copy is not complete. Files that arrived stay there. The same copy again brings only the missing ones to a computer.`); } finally { this.copies.delete(g); }
  }
  report(name, j) { const u = j.use || {}; return `${j.waiting ? `Not started yet: somebody at ${name} has to allow it there first (job ${j.id}).` : j.state === 'running' ? `Still running on ${name} after ${j.seconds} s (job ${j.id}).` : j.state === 'done' ? `Finished on ${name} after ${j.seconds} s with exit code ${j.exit}.` : `Ended on ${name} after ${j.seconds} s: ${j.state}.`}${u.cpu != null ? ` Whole computer meanwhile: processor ${u.cpu}% on average, memory up to ${u.memoryGB} GB${u.gpu != null ? `, graphics ${u.gpu}%` : ''}.` : ''}\n\nOutput:\n${cut(j.out.trim(), 20000) || '(none)'}`; }
  // --- commands there ---
  // A command is written down before it is sent and until its result is here, so that neither a gap in the line nor a restart of Uniroof loses it.
  // Its key makes sure that it starts once, however often the request has to be sent.
  open(chat, link, computer, v) {
    const key = require('node:crypto').randomUUID(), asked = Date.now(); if (computer !== 'here') this.get(computer); const t = { key, state: 'prepared', name: 'start-' + key.slice(0, 8), chat: chat.id, computer, asked, until: asked + T.start + v.seconds * 1000 + T.after, ...v };
    this.hold(t, link); if (computer !== 'here' && !this.keep()) { this.jobs.delete(key); throw this.unsaved(); } this.tell(); return t;
  }
  unsaved() { return new Error(`It was not started: this computer cannot write down the command, so it could be lost. ${Object.values(this.troubles).join(' ')}`); }
  hold(t, link) { if (t.id && link) (link.ids ||= new Map()).set(t.id, t.key); Object.defineProperty(t, 'link', { value: link }); for (const k of ['last', 'halting', 'halted', 'soon']) Object.defineProperty(t, k, { writable: true, value: undefined }); this.jobs.set(t.key, t); } // these are not saved
  to(t, state) { t.state = state; const ok = this.keep(); this.tell(); return ok; }
  // Saves the list. false: it could not be saved, so nothing new may start.
  keep() {
    if (this.closed) return true; if (!this.load()) return false; const l = [...[...this.jobs.values()].filter(t => t.key && t.computer !== 'here').map(t => ({ ...t, by: t.by && { name: t.by.name, guest: t.by.guest, ask: t.by.ask, over: t.by.over } })), ...this.before.filter(t => !this.jobs.has(t.key))]; if (!l.length && !this.kept) return true;
    try { fs.mkdirSync(this.dir, { recursive: true }); whole(this.file, `[${l.map(t => '\n' + JSON.stringify(t)).join(',')}\n]\n`); this.kept = l.length; this.trouble('save'); return true; } catch (e) { this.trouble('save', `The commands on other computers cannot be saved (${e.code || e.message}). When Uniroof ends now, their results may be lost.`); return false; }
  }
  // Reads the saved list once, before it is written for the first time. A damaged one is kept beside it, and what can be read goes on.
  load() {
    if (this.before) return true; const get = f => { try { return saved(fs.readFileSync(f, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; } }; let x; try { x = get(this.file); if (!x) { x = get(this.file + '.new'); if (!x?.list.length && !x?.bad.length) x = null; } } catch (e) { this.trouble('read', `The saved commands on other computers cannot be read (${e.code || e.message}). Uniroof keeps trying.`); return false; }
    if (!x) { this.trouble('read'); this.before = []; return true; } // the newer one alone: Uniroof ended just before it got its place
    let { list } = x; if (x.damaged) {
      try { fs.copyFileSync(fs.existsSync(this.file) ? this.file : this.file + '.new', path.join(this.dir, `jobs-damaged-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.json`)); } catch (e) { this.trouble('read', `The saved commands on other computers are damaged and cannot be put aside (${e.code || e.message}).`); return false; }
      try { const n = get(this.file + '.new'); list = [...new Map([...list, ...n.list].map(t => [t.key, t])).values()]; } catch { /* no newer one */ }
      this.trouble('damaged', `The saved list of commands on other computers was damaged. ${list.length} could be read and go on${x.bad.length ? `, ${x.bad.length} could not` : ''}. The damaged list is kept in ${this.dir}.`);
      for (const b of x.bad) { const get = k => { const m = new RegExp(`"${k}":("(?:[^"\\\\]|\\\\.)*")`).exec(b); try { return m && JSON.parse(m[1]); } catch { return null; } }; const key = get('key'); if (get('chat') && !list.some(t => t.key === key)) this.note(get('chat'), `The saved list of commands on other computers was damaged, so the result of one of this chat will not arrive${get('command') ? ': ' + cut(get('command'), 300) : '.'}`); }
    }
    this.trouble('read'); this.before = list; this.kept = list.length || (x.damaged ? 1 : 0); return true;
  }
  note(id, text) { try { this.hub.chat(id); this.hub.put(id, { kind: 'note', text }); } catch (e) { console.error(e.message); } } // for the user, without waking the chat
  drop(t) {
    if (t.link?.ids?.get(t.id) === t.key) t.link.ids.delete(t.id); if (!this.jobs.delete(t.key) || this.closed) return; this.keep(); this.tell(); if (t.quiet && t.halted === false && (!t.last || t.last.state === 'running')) this.note(t.chat, `It could not be confirmed that this command was stopped on ${this.called(t)}, so it may still run there: ${cut(t.command, 300)}`);
  }
  called(t) { return this.s.list.find(c => c.id === t.computer)?.name || t.link?.name || (t.computer === 'here' ? HERE : 'a computer that was removed'); }
  async start(t) {
    const l = t.link, name = this.called(t); const got = j => { t.id = j.id; t.last = j; (l.ids ||= new Map()).set(j.id, t.key); this.to(t, 'running'); if (t.ends) this.halt(t); return j; };
    const run = () => l.post('/run', { command: t.command, folder: t.folder, seconds: t.seconds, key: t.key }, { agent: false, leave: () => { if (t.ends) return false; if (t.state === 'prepared' && !this.to(t, 'sent')) { t.state = 'prepared'; throw this.unsaved(); } } });
    if (t.computer === 'here') { if (t.ends) throw new Error('It was stopped before it began.'); return got(await run()); }
    try {
      return await l.steady(async () => {
        const late = t.again || Date.now() > t.asked + T.start; if (t.state === 'prepared') { if (t.ends) throw new Error('It was stopped before it began.'); if (late) throw new Error(`It was not started: ${name} could not be reached for ${Math.round(T.start / 60000)} minutes.`); if (!l.keys) l.keys = !!(await l.post('/info')).can?.keys; t.keys = l.keys; return got(await run()); }
        const i = await l.post('/info'); // it left, but no answer came: it may be running there
        if (!i.can?.keys) throw this.unclear(t, i, name); const lost = !t.keys || Date.now() - t.asked > T.known; if (!lost && !t.ends && !late) return got(await run()); // lost: an unknown key proves nothing, because the Uniroof there was an older one when the command left, or it has forgotten the key by now
        return got(await l.post('/job', { key: t.key }).catch(async e => { if (e.status !== 404) throw e; if (lost) throw this.unclear(t, i, name); await l.post('/stop', { key: t.key }); throw new Error(t.again ? `It was not started: Uniroof was closed before the command arrived on ${name}.` : `It was not started: the line to ${name} was gone for too long.`); })); // stopped too, so that it cannot begin after this was said
      }, { over: w => t.state === 'prepared' ? t.ends || w > T.start : t.quiet || w > T.after && Date.now() > t.until });
    } catch (e) {
      if (t.ends && (e.code === 'held' || t.state === 'prepared')) throw new Error('It was stopped before it began.'); if (!broken(e)) throw e;
      throw new Error(there(t) ? `The line to ${name} broke while the command was sent and did not come back, so it is not known whether it ran there. Look there before you start it again.` : `It was not started: ${name} could not be reached for ${Math.round(T.start / 60000)} minutes. ${e.message}`);
    }
  }
  // An older version there does not know keys, also when it has been updated since, so the command is not sent a second time. One with the same text there may belong to another chat, so it is only named.
  unclear(t, info, name) {
    const l = (info.running || []).filter(j => j.command === t.command).map(j => j.id);
    return fail(409, `The line to ${name} broke just when the command was sent. That computer cannot tell whether it arrived, so it was not sent again. ${l.length ? `Running there with the same text: ${l.join(', ')}. That can be this one or one of another chat.` : 'It is not running there now: it never began, or it has ended.'} Look there before you start it again.`);
  }
  // One open question for minutes: the other side answers the moment the command ends. In between nothing is sent.
  async follow(t) {
    const l = t.link, name = this.called(t); const gone = () => fail(410, `Uniroof was closed or started again on ${name} while the command ran, which ends it. Its result is lost.`);
    for (;;) {
      const at = Date.now(), left = T.soon - (at - t.asked), wait = left > 0 ? left : T.wait; let j;
      try { j = await l.steady(() => l.post('/job', { id: t.id, key: t.key, wait }, { agent: l.waits, ms: wait + T.answer }), { over: w => t.quiet || w > T.after && Date.now() > t.until }); }
      catch (e) { if ([404, 410, 503].includes(e.status)) throw gone(); if (!broken(e)) throw e; throw new Error(`The line to ${name} is gone, and the time limit of the command has passed. What became of it is not known. When ${name} is back, computer_check with job ${t.id} may still show it.`); }
      if (j.command !== t.command || l.ids.get(t.id) !== t.key) throw gone(); /* an older version counts from 1 again after its restart */ t.last = j; if (j.state !== 'running') return j; if (Date.now() - t.asked >= T.soon) t.soon?.(); if (Date.now() - at < Math.min(wait, 1000)) await sleep(1000);
    }
  }
  // Ends a command there, also when the line is down now: then as soon as it is back, even after a restart here. halted: true when that computer took the
  // stop or does not have the command any more, false when it stays open whether it still runs.
  halt(t) {
    if (!t.ends) { t.ends = true; this.keep(); this.tell(); } if (t.computer === 'here') { if (t.id) t.link.post('/stop', { id: t.id }).catch(() => {}); return; }
    if (t.state !== 'prepared' && !(t.halting && t.halted === undefined)) t.halted = undefined, t.halting = t.link.steady(async () => { const { id } = t; const say = () => t.link.post('/stop', { id: t.id, key: t.key }); try { await say(); } catch (e) { if (e.status !== 404 || id || !t.id) throw e; await say(); } }, { over: w => w > T.after && Date.now() > t.until }).then(() => { t.halted = true; }, e => { t.halted = e.status === 410 || e.status === 404 && !!t.id; this.tell(); }); return t.halting;
  }
  // Whether a command has really ended there. null: the line is down.
  async ended(c, ref) { try { return (await this.near(c, l => l.post('/job', { ...ref, wait: T.end }, { agent: l.waits, ms: T.end + T.answer }))).state !== 'running'; } catch (e) { if ([404, 410].includes(e.status)) return true; if (broken(e)) return null; throw e; } }
  // The whole way of a command. Its place in the list is kept until a stop has arrived there too.
  async whole(t) { try { const j = t.id ? null : await this.start(t); return j && j.state !== 'running' ? j : await this.follow(t); } finally { if (t.quiet) await t.halting; } }
  send(t, work) { // its result as a message to the chat
    const more = t.test ? `This belonged to the test "${t.test}". Uniroof was closed meanwhile, so there is no comparison, only this.\n\n` : '';
    return work.then(j => this.report(this.called(t), j), e => e.message).then(text => { t.text = `$ ${t.command}\n\n${more}${text}`; if (!t.quiet) this.to(t, 'ended'); return this.deliver(t); }).catch(e => console.error(e));
  }
  // Once: the message has a name made from the key, and the chat takes each name only once. The command stays in the list until the chat has read it.
  async deliver(t) {
    while (!t.quiet && !this.closed) {
      try { this.hub.arrive(t.chat, { title: this.called(t), depth: t.depth, by: t.by, text: t.text, key: 'job-' + t.key, taken: () => this.drop(t) }); this.trouble('give'); if (this.jobs.has(t.key)) this.to(t, 'queued'); return; }
      catch (e) { this.trouble('give', `A result from ${this.called(t)} could not be given to its chat yet (${e.code || e.message}). Uniroof keeps trying.`); await sleep(T.most); }
    }
    this.drop(t);
  }
  // After a start of Uniroof: goes on with what was running when it ended.
  resume() {
    if (this.closed) return; if (!this.load()) { setTimeout(() => this.resume(), T.most).unref?.(); return; } const me = this;
    while (this.before.length) { const t = this.before.shift(); try { // one by one: what has not had its turn yet stays part of every save
      const c = this.s.list.find(c => c.id === t.computer); if (!c && !over(t) || this.jobs.has(t.key)) continue; try { this.hub.chat(t.chat); } catch { t.quiet = true; }
      if (t.by) { const { name, guest, ask, over } = t.by; const g = () => { const h = me.host; return !over && h && !h.paused.has(guest) && h.guests.find(g => g.id === guest); }; t.by = { name, guest, get ask() { const x = g(); return ask || !x || level(x.may).chats !== 'full'; }, get over() { const x = g(); return !x || !['use', 'full'].includes(level(x.may).chats); } }; } // the computer whose message set this going may have been shut out since
      this.hold(t, c && this.link(c)); if (t.quiet && !there(t)) { this.jobs.delete(t.key); continue; } if (over(t)) { this.deliver(t); continue; }
      if (t.state === 'prepared') { this.send(t, Promise.reject(new Error('It was not started: Uniroof was closed before the command left this computer.'))); continue; } t.again = true; if (t.quiet || t.ends) this.halt(t); this.send(t, this.whole(t));
    } catch (e) { this.jobs.delete(t.key); this.trouble('entry', `A saved command could not be taken up again: ${e.message}`); } }
    this.keep(); this.tell();
  }
  later(chat, name, depth, by, work) { work.then(t => t && this.hub.arrive(chat.id, { title: name, depth, by, ...t }), e => this.hub.arrive(chat.id, { title: name, depth, by, text: `It stopped: ${e.message}` })).catch(() => {}); }
  stopChat(id, gone) { for (const g of this.copies) if (g.chat === id) g.on = false; for (const j of [...this.jobs.values()]) if (j.chat === id) { if (j.state === 'queued' && !gone) continue; j.quiet = true; if (over(j)) this.drop(j); else this.end(j); } } // queued: the chat decides itself what happens to it
  end(j) { return j.stop ? j.stop() : this.halt(j); }
  job(computer, id) { return [...this.jobs.values()].find(j => j.computer === computer && (j.id === id || j.name === id)); }
  async stop(computer, id) { const j = this.job(computer, id); if (j) await Promise.race([this.end(j), sleep(5000)]); }

  async tool(chat, name, a) {
    const depth = (this.hub.state(chat.id).turn?.job.depth ?? 0) + 1, by = this.hub.state(chat.id).turn?.job.from;
    if (name === 'list') { await this.refresh(); return JSON.stringify({ computers: this.s.list.map(c => { const s = this.seen.get(c.id); return { name: c.name, ...(s.online ? s.info : { reachable: false, last_known: s.info?.system }) }; }), this_computer: { ...(await (this.here ||= new Worker(this.dir)).info()), folder: undefined, running: undefined } }, null, 1); }
    if (name === 'test') return this.test(chat, a, depth, by); const c = this.find(a.computer);
    if (name === 'run') {
      await this.may(chat, c, `run a command on ${c.name}`, `${a.command}${a.folder ? `\n\nIn: ${a.folder}` : ''}`); const seconds = a.seconds || 600; const t = this.open(chat, this.link(c), c.id, { command: a.command, folder: a.folder, seconds, depth, by });
      const soon = new Promise(r => { t.soon = r; }); const work = this.whole(t); let clock; const r = await Promise.race([work.then(j => ({ j }), e => ({ e })), soon, new Promise(r => { clock = setTimeout(r, T.soon + 3000); })]); clearTimeout(clock); if (r) { this.drop(t); if (r.e) throw r.e; return this.report(c.name, r.j); }
      this.send(t, work); return `${this.where(c, t)}\n\nThe rest arrives here as a new message when it ends, at the latest ${seconds} s after its start${t.last?.waiting ? ', or when nobody there allows it within ten minutes' : ''}. Gaps in the line are waited out, so do not start it again. Do other work or end your turn; do not wait for it.`;
    }
    if (name === 'check') { const t = this.job(c.id, a.job); if (t && !t.id) return this.where(c, t); try { return this.report(c.name, await this.near(c, l => l.post('/job', { id: t?.id || a.job }))); } catch (e) { if (t && broken(e)) return this.where(c, t); throw e; } }
    if (name === 'stop') {
      const t = this.job(c.id, a.job); let ref = { id: a.job };
      if (t) {
        if (!await Promise.race([Promise.resolve(this.halt(t)).then(() => true), sleep(20000)])) return `The line to ${c.name} is down. It is stopped there as soon as the line is back.`; if (t.state === 'prepared') return 'Stopped before it began.';
        if (!t.halted) return `${c.name} could not confirm the stop, so the command may still run there. Look there, or check it again.`; ref = { id: t.id, key: t.key };
      } else try { await this.near(c, l => l.post('/stop', ref)); } catch (e) { if (!broken(e)) throw e; return `The line to ${c.name} is down, so it is not known whether the stop arrived. The command may still run there. Try again later.`; }
      const over = await this.ended(c, ref); return over ? 'Stopped.' : over === null ? `The stop arrived on ${c.name}, then the line broke, so its end is not confirmed yet.` : `The stop arrived on ${c.name}, but the command has not ended there yet (job ${ref.id || a.job}). Check it again before you count on it.`;
    }
    if (name === 'send') { const from = this.mine(chat, a.from); const to = String(a.to || path.basename(from)).replace(/\\/g, '/'); await this.may(chat, c, `copy files to ${c.name}`, `${from}\n→ ${to} in its shared folder`); const r = await this.copying(chat, c, (l, on) => this.copy(l, from, to, on)); return `Copied ${r.sent} file${r.sent === 1 ? '' : 's'} (${(r.bytes / 1e6).toFixed(1)} MB) to ${to} on ${c.name}; ${r.same} were already the same.`; }
    if (name === 'fetch') {
      const to = this.mine(chat, a.to || path.basename(a.from)); await this.may(chat, c, `copy files from ${c.name}`, `${a.from} in its shared folder\n→ ${to}`); return this.copying(chat, c, async (l, on) => { const all = await l.steady(() => l.post('/list', { path: a.from }), { over: w => !on() || w > T.meet }); if (!all.length) throw new Error(`There is nothing at ${a.from} on ${c.name}.`); await each(all, 4, f => { if (!on()) throw new Error('It was stopped.'); const f1 = this.under(to, f.path); return l.fetch(f.path ? `${a.from}/${f.path}` : a.from, f1, f.time, null, on, f.path ? () => { this.mine(chat, f1); this.within(to, f1); } : () => this.mine(chat, f1)); }); return `Copied ${all.length} file${all.length === 1 ? '' : 's'} to ${to}.`; });
    }
    if (name === 'screen') { await this.may(chat, c, `see the screen of ${c.name}`); const p = this.picture(await this.near(c, l => l.screen())); return { image: p.data.toString('base64'), type: p.type }; }
  }
  where(c, t) { // what is known of a command without asking there
    if (!t.id) return t.state === 'sent' ? `The line to ${c.name} broke while the command was sent, so it is not known yet whether it runs there (${t.name}). Uniroof finds out as soon as the line is back; it starts only once.` : `Not started yet: ${c.name} cannot be reached at the moment (${t.name}). Uniroof keeps trying for ${Math.round(T.start / 60000)} minutes and starts it only once.`;
    return `${t.link.down ? `The line to ${c.name} is down at the moment; the command goes on there. Last known:\n\n` : ''}${this.report(c.name, t.last || { id: t.id, state: 'running', seconds: Math.round((Date.now() - t.asked) / 1000), out: '' })}`;
  }
  // A folder in the target may be a link that leads somewhere else: nothing is written through it.
  within(dir, f) {
    if (!fs.existsSync(dir)) return; let up = path.dirname(f); while (!fs.lstatSync(up, { throwIfNoEntry: false })) up = path.dirname(up); let real; try { real = fs.realpathSync.native(up); } catch { /* a link to nowhere */ }
    const x = real && path.relative(fs.realpathSync.native(dir), real); if (real === undefined || x === '..' || x.startsWith('..' + path.sep) || path.isAbsolute(x)) throw new Error(`${up} is a link that leads out of ${dir}, so nothing was copied through it.`);
  }
  under(dir, rel) { if (!rel) return dir; const f = path.resolve(dir, rel); if (/[:\0]/.test(rel) || !f.startsWith(path.resolve(dir) + path.sep)) throw new Error('A file with an unusable name was left out.'); return f; }

  // --- the same test on several computers ------------------------------------------------------------------------
  async test(chat, a, depth, by) {
    const key = path.resolve(chat.cwd).toLowerCase(); const saved = this.s.tests[key]?.[slug(a.name)]; const given = Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined)); const t = { seconds: 60, pictures: [], collect: [], ...saved, ...given }; if (!t.start) throw new Error('Say how the game starts (start). It is remembered under this name for the next time.'); if (t.frame_rate) try { new RegExp(t.frame_rate); } catch { throw new Error('frame_rate is not a valid pattern.'); }
    const folder = t.folder ? this.mine(chat, t.folder) : null; if (folder && !fs.existsSync(folder)) throw new Error(`There is no ${folder}.`); if (folder && !fs.statSync(folder).isDirectory()) throw new Error('folder must be a folder.');
    const group = { chat: chat.id, computer: 'here', id: slug(a.name) + Math.random(), command: `Test "${a.name}": preparing`, quiet: false, stop() { this.quiet = true; } }; const going = () => { if (group.quiet) throw new Error('It was stopped.'); }; this.jobs.set(group, group); // it can be stopped from here on
    try {
      let who = t.computers; if (!who?.length) { await this.refresh(); who = [HERE, ...this.s.list.filter(c => this.seen.get(c.id)?.online).map(c => c.name)]; } const on = [...new Set(who.map(w => String(w).trim().toLowerCase() === HERE ? null : this.find(w)))];
      const cmd = c => (c && this.seen.get(c.id)?.info?.platform === 'darwin' && t.start_mac) || t.start; for (const c of on) { going(); if (c) try { this.seen.set(c.id, { online: true, info: await this.near(c, l => l.post('/info')) }); } catch (e) { throw new Error(`${c.name} cannot be reached: ${e.message}`); } }
      for (const c of on) { going(); await this.may(chat, c, `test "${t.name}" on ${c?.name || HERE}`, `${folder && c ? `Copies ${folder} there (only what changed)\n` : ''}${cmd(c)}\nRuns up to ${t.seconds} s${t.pictures.length ? `, pictures of the screen after ${t.pictures.join(', ')} s` : ''}${t.collect.length ? `\nBrings back ${t.collect.join(', ')}` : ''}`); } going();
      (this.s.tests[key] ||= {})[slug(t.name)] = t; this.hub.store.save(); const out = path.join(this.dir, 'tests', `${slug(t.name)}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}`);
      this.later(chat, `Test "${t.name}"`, depth, by, Promise.all(on.map(c => this.one(chat, c, t, cmd(c), folder, path.join(out, slug(c?.name || HERE)), group, depth, by).catch(e => ({ name: c?.name || HERE, error: e.message })))).then(l => group.quiet ? null : this.compare(t, l, out)));
      return `Started on ${on.map(c => c?.name || HERE).join(', ')}. The comparison arrives here as a new message when all have ended. End your turn when you have nothing else to do.`;
    } finally { this.jobs.delete(group); }
  }
  async one(chat, c, t, command, folder, out, group, depth, by) {
    const name = c?.name || HERE; const link = c ? this.link(c) : new Here(folder || chat.cwd); const base = c && folder ? `tests/${slug(t.name)}` : '.'; const wait = { chat: chat.id, computer: c?.id || 'here', id: slug(t.name) + Math.random(), command: `Test "${t.name}": copying`, stop: () => { group.quiet = true; } }; this.jobs.set(wait, wait); this.tell();
    try {
      const copied = c && folder ? await this.copy(link, folder, base, () => !group.quiet) : null; if (group.quiet || wait.quiet) { group.quiet = true; return { name }; } const before = new Map((t.collect.length ? await link.steady(() => link.post('/list', { path: base })) : []).map(f => [f.path, `${f.size} ${f.time}`])); const info = await link.steady(() => link.post('/info')); if (group.quiet || wait.quiet) { group.quiet = true; return { name }; } // stopped meanwhile
      const k = this.open(chat, link, c?.id || 'here', { command, folder: base, seconds: t.seconds, depth, by, test: t.name }); this.jobs.delete(wait); this.tell(); let ended = false, j; try { j = await this.start(k); while (j.state === 'running' && j.waiting) { await sleep(1000); j = await link.steady(() => link.post('/job', { id: k.id, key: k.key }), { over: w => k.quiet || w > T.after }); } } catch (e) { if (k.quiet) await k.halting; this.drop(k); if (k.quiet) { group.quiet = true; return { name }; } throw e; } const start = Date.now(); const shots = []; let noShot;
      const pictures = (async () => { for (const s of [...t.pictures].sort((x, y) => x - y).slice(0, 10)) { while (!ended && Date.now() < start + s * 1000) await sleep(200); if (ended) break; try { const p = this.picture(await link.screen()); fs.mkdirSync(out, { recursive: true }); const f = path.join(out, `after-${s}s${p.ext}`); fs.writeFileSync(f, p.data); shots.push(f); } catch (e) { noShot = e.message; } } })();
      let r; try { r = await this.follow(k); } catch (e) { if (!k.quiet) throw e; } finally { ended = true; if (k.quiet) await k.halting; this.drop(k); } if (k.quiet) { group.quiet = true; return { name }; } if (r.exit == null && /^not allowed/.test(r.state)) throw new Error('it was not allowed by the person at that computer.'); await pictures; const files = []; let text = r.out;
      if (t.collect.length) { const res = t.collect.map(glob); for (const f of (await link.steady(() => link.post('/list', { path: base }))).filter(f => before.get(f.path) !== `${f.size} ${f.time}` && res.some(x => x.test(f.path))).slice(0, 50)) { if (f.size > 200e6) continue; const to = this.under(path.join(out, 'files'), f.path); await link.fetch(base === '.' ? f.path : `${base}/${f.path}`, to, f.time); files.push(to); if (f.size < 20e6 && /\.(log|txt|csv|json)$/i.test(f.path)) text += '\n' + fs.readFileSync(to, 'utf8'); } }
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
  // Closing Uniroof ends what its chats started elsewhere; a stop that does not get through now is sent at the next start. With goOn (the switch in the Computers window) commands run on and their results arrive after the next start; tests on several computers are ended all the same.
  goOn(on) { this.s.quit = on ? 'go on' : undefined; this.hub.store.save(); this.tell(); }
  async quit() {
    this.host?.stop(); const l = [...this.jobs.values()].filter(j => !over(j) && (this.s.quit !== 'go on' || !j.key || j.test)); for (const j of l) j.quiet = true; await Promise.race([Promise.all(l.map(j => this.end(j))), sleep(1500)]); await sleep(0); // a result that is here already stays until its chat has read it
    for (const j of l) if (j.halted) this.jobs.delete(j.key); this.keep(); this.closed = true; for (const x of this.links.values()) x.close();
  }
}
module.exports = { Computers, frames, glob };
