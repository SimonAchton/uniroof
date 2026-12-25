'use strict';
// The user's other computers: which are paired, what a chat may do on them, and the same game test on several at once. The connection itself is computer.cjs.
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { Host, Remote, Worker, identity, find, addresses, level, T, broken, fail } = require('./computer.cjs');
const sleep = ms => new Promise(r => setTimeout(r, ms)); const HERE = 'this computer'; const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'test'; const cut = (s, n) => s.length > n ? '…' + s.slice(-n) : s;
const glob = g => new RegExp('^' + String(g).replace(/\\/g, '/').replace(/^\.\//, '').replace(/[.+^${}()|[\]]/g, '\\$&').replace(/\*\*\/|\*\*|\*|\?/g, m => m === '**/' ? '(?:.*/)?' : m === '**' ? '.*' : m === '*' ? '[^/]*' : '[^/]') + '$', 'i');
async function each(list, n, fn) { const todo = [...list]; await Promise.all(Array.from({ length: n }, async () => { while (todo.length) try { await fn(todo.shift()); } catch (e) { todo.length = 0; throw e; } })); }
// Frame rates a game wrote down: "60.2 fps", "FPS: 58", "frame rate 61", or a pattern of the test's own whose first group is the number.
function frames(text, own) {
  const l = []; const res = own ? [new RegExp(own, 'gi')] : [/(\d+(?:\.\d+)?)\s*fps\b/gi, /\b(?:fps|frame ?rate)\b[^\d\n]{0,12}(\d+(?:\.\d+)?)(?!\s*ms)/gi]; for (const re of res) for (const m of text.matchAll(re)) { const v = Number(m[1]); if (v > 0 && v < 2000) l.push(v); } if (!l.length) return null;
  l.sort((a, b) => a - b); return { average: Math.round(l.reduce((a, b) => a + b) / l.length * 10) / 10, low: Math.round(l[Math.floor(l.length * .01)] * 10) / 10, count: l.length };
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
    Object.assign(this, { hub, picture, dir: path.join(dir, 'computers') }); this.links = new Map(); this.seen = new Map(); this.jobs = new Map(); this.copies = new Set(); this.seeks = new Map(); this.file = path.join(this.dir, 'jobs.json'); this.s = hub.store.data.settings.computers ||= {}; this.s.list ||= []; this.s.tests ||= {};
    hub.on('turn-end', (c, r) => { if (r.stopped) this.stopChat(c.id); }); hub.on('closed', id => this.stopChat(id));
  }
  get me() { return this._me ||= identity(this.dir); }
  tell() { this.hub.emit('event', { type: 'computers', state: this.state() }); }
  state() {
    const h = this.host; return { list: this.s.list.map(c => ({ ...c, ...this.seen.get(c.id), jobs: [...this.jobs.values()].filter(j => j.computer === c.id).map(j => ({ id: j.id || j.name, command: j.command, note: j.link && (j.ends ? 'Stopping' : !j.id ? j.link.down ? 'Not started yet: the line is down, Uniroof keeps trying' : 'Starting' : j.link.down ? 'The line is down; it goes on there' : undefined) })) })),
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
  link(c) {
    let l = this.links.get(c.id); if (l) { Object.assign(l, { address: c.address, port: c.port || l.port }); return l; } l = new Remote(this.me, c); this.links.set(c.id, l);
    l.lost = () => this.seek(c); l.back = () => { this.seen.set(c.id, { ...this.seen.get(c.id), online: true }); this.tell(); }; return l;
  }
  // Looks on the network whether a computer has another address now. soft: not more than every 20 s, for things that are tried again and again.
  seek(c, soft = true) {
    const s = this.seeks.get(c.id); if (s && (s.busy || soft && Date.now() - s.at < 20000)) return s.busy ? s.p : Promise.resolve(false); const n = { busy: true }; this.seeks.set(c.id, n);
    return n.p = (async () => {
      const now = (await find()).find(x => x.id === c.id); if (!this.s.list.includes(c)) return false; if (!now || now.address === c.address && now.port === c.port) { this.seen.set(c.id, { ...this.seen.get(c.id), online: false }); this.tell(); return false; }
      Object.assign(c, { address: now.address, port: now.port }); this.link(c); this.hub.store.save(); return true;
    })().catch(() => false).finally(() => { n.busy = false; n.at = Date.now(); });
  }
  // Asks a paired computer; when it moved to another address it is looked for on the network once.
  async on(c, fn) { try { return await fn(this.link(c)); } catch (e) { if (!['away', 'other'].includes(e.code) || !await this.seek(c, false)) throw e; return fn(this.link(c)); } }
  // The same through a short gap in the line. Only for what may be asked twice.
  near(c, fn, o) { const l = this.link(c); return l.steady(() => fn(l), o); }
  async look(c) { try { const info = await this.on(c, l => l.post('/info')); this.seen.set(c.id, { online: true, info }); } catch (e) { this.seen.set(c.id, { ...this.seen.get(c.id), online: false, error: e.message }); } return this.seen.get(c.id); }
  async refresh() { await Promise.all(this.s.list.map(c => this.look(c))); this.tell(); }
  async around() { const mine = this.me.id; return (await find()).filter(x => x.id !== mine && !this.s.list.some(c => c.id === x.id)); }
  async pair(to, code) {
    const m = /^\s*([\w.-]+)(?::(\d+))?\s*$/.exec(to.address || ''); if (!m) throw new Error('Type the address shown on the other computer, for example 192.168.1.20.'); const r = new Remote(this.me, { address: m[1], port: Number(to.port || m[2]) || undefined });
    try { const p = await r.pair(code, os.hostname().replace(/\.local$/, '')); let name = p.name; for (let n = 2; this.s.list.some(c => c.id !== p.id && c.name.toLowerCase() === name.toLowerCase()); n++) name = `${p.name} ${n}`; this.s.list = [...this.s.list.filter(c => c.id !== p.id), { ...p, name, trust: 'ask' }]; this.hub.store.save(); await this.look(this.get(p.id)); this.tell(); } finally { r.close(); }
  }
  set(id, patch) { const c = this.get(id); if ('name' in patch) { const n = String(patch.name).trim().slice(0, 40); if (!n) return; if (n.toLowerCase() === HERE || this.s.list.some(x => x !== c && x.name.toLowerCase() === n.toLowerCase())) throw new Error('That name is already used.'); c.name = n; } if ('trust' in patch) c.trust = patch.trust === 'always' ? 'always' : 'ask'; this.hub.store.save(); this.tell(); }
  async remove(id) { const c = this.get(id); for (const j of this.jobs.values()) if (j.computer === id) { j.quiet = true; this.keep(j); } this.link(c).post('/bye', {}, { ms: 4000 }).catch(() => {}).finally(() => { this.links.get(id)?.close(); this.links.delete(id); }); this.s.list = this.s.list.filter(x => x !== c); this.seen.delete(id); this.hub.store.save(); this.tell(); }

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
  async copy(link, from, to, on) { // sends what is new or changed; removes nothing. on: whether it is still wanted
    if (!fs.existsSync(from)) throw new Error(`There is no ${from}.`); if (fs.statSync(from).isFile()) { await link.send(from, to, undefined, on); return { sent: 1, same: 0, bytes: fs.statSync(from).size }; }
    const all = new Worker(from).list('.').filter(f => !/(^|\/)\.git\//.test(f.path)); const there = new Map((await link.steady(() => link.post('/list', { path: to }), { over: w => w > T.meet })).map(f => [f.path, f])); const todo = all.filter(f => { const t = there.get(f.path); return !t || t.size !== f.size || Math.abs(t.time - f.time) > 2000; }); let bytes = 0;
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
    const key = require('node:crypto').randomUUID(), asked = Date.now(); const t = { key, name: 'start-' + key.slice(0, 8), chat: chat.id, computer, asked, until: asked + T.start + v.seconds * 1000 + T.after, ...v };
    this.hold(t, link); this.keep(t); this.tell(); return t;
  }
  hold(t, link) { Object.defineProperty(t, 'link', { value: link }); for (const k of ['last', 'halting', 'halted', 'soon']) Object.defineProperty(t, k, { writable: true, value: undefined }); this.jobs.set(t.key, t); } // these are not saved
  keep() {
    if (this.closed) return; const l = [...this.jobs.values()].filter(t => t.key && t.computer !== 'here').map(t => ({ ...t, by: t.by && { name: t.by.name, guest: t.by.guest, ask: t.by.ask, over: t.by.over } })); if (!l.length && !this.kept) return; this.kept = l.length;
    try { fs.mkdirSync(this.dir, { recursive: true }); fs.writeFileSync(this.file + '.new', JSON.stringify(l), { mode: 0o600 }); fs.renameSync(this.file + '.new', this.file); } catch (e) { console.error(e.message); }
  }
  drop(t) { if (this.jobs.delete(t.key) && !this.closed) { this.keep(); this.tell(); } }
  called(t) { return this.s.list.find(c => c.id === t.computer)?.name || HERE; }
  async start(t) {
    const l = t.link, name = this.called(t); const got = j => { t.id = j.id; t.last = j; this.keep(); this.tell(); if (t.ends) this.halt(t); return j; };
    const run = () => l.post('/run', { command: t.command, folder: t.folder, seconds: t.seconds, key: t.key }, { agent: false, leave: () => { if (t.ends) return false; if (!t.sent) { t.sent = Date.now(); this.keep(); } } });
    if (t.computer === 'here') { if (t.ends) throw new Error('It was stopped before it began.'); return got(await run()); }
    try {
      return await l.steady(async () => {
        const late = Date.now() > t.asked + T.start; if (!t.sent) { if (t.ends) throw new Error('It was stopped before it began.'); if (late) throw new Error(`It was not started: ${name} could not be reached for ${Math.round(T.start / 60000)} minutes.`); return got(await run()); }
        const i = await l.post('/info'); // it left, but no answer came: it may be running there
        if (!i.can?.keys) return got(await this.guess(t, i, name)); if (!t.ends && !late) return got(await run());
        return got(await l.post('/job', { key: t.key }).catch(async e => { if (e.status !== 404) throw e; await l.post('/stop', { key: t.key }); throw new Error(`It was not started: the line to ${name} was gone for too long.`); })); // stopped too, so that it cannot begin after this was said
      }, { over: w => t.sent ? t.quiet || w > T.after && Date.now() > t.until : t.ends || w > T.start });
    } catch (e) {
      if (t.ends && (e.code === 'held' || !t.sent)) throw new Error('It was stopped before it began.'); if (!broken(e)) throw e;
      throw new Error(t.sent ? `The line to ${name} broke while the command was sent and did not come back, so it is not known whether it ran there. Look there before you start it again.` : `It was not started: ${name} could not be reached for ${Math.round(T.start / 60000)} minutes. ${e.message}`);
    }
  }
  // An older version there does not know keys, so the command is not sent a second time. It is found by its text, if it still runs.
  async guess(t, info, name) {
    const known = new Set([...this.jobs.values()].filter(x => x.computer === t.computer).map(x => x.id)); const l = []; for (const j of info.running || []) if (j.command === t.command && !known.has(j.id)) try { l.push(await t.link.post('/job', { id: j.id, wait: 0 })); } catch (e) { if (!e.status) throw e; }
    if (l.length === 1) return l[0]; throw fail(409, `The line to ${name} broke just when the command was sent. The older Uniroof there cannot tell whether it arrived, so it was not sent again. ${l.length ? `Several with this text run there: ${l.map(j => j.id).join(', ')}.` : 'It is not running there now: it never began, or it has ended.'} Look there before you start it again.`);
  }
  // One open question for minutes: the other side answers the moment the command ends. In between nothing is sent.
  async follow(t) {
    const l = t.link, name = this.called(t); const gone = () => fail(410, `Uniroof was closed or started again on ${name} while the command ran, which ends it. Its result is lost.`);
    for (;;) {
      const at = Date.now(), left = T.soon - (at - t.asked), wait = left > 0 ? left : T.wait; let j;
      try { j = await l.steady(() => l.post('/job', { id: t.id, key: t.key, wait }, { agent: l.waits, ms: wait + T.answer }), { over: w => t.quiet || w > T.after && Date.now() > t.until }); }
      catch (e) { if ([404, 410].includes(e.status)) throw gone(); if (!broken(e)) throw e; throw new Error(`The line to ${name} is gone, and the time limit of the command has passed. What became of it is not known. When ${name} is back, computer_check with job ${t.id} may still show it.`); }
      if (j.command !== t.command) throw gone(); t.last = j; if (j.state !== 'running') return j; if (Date.now() - t.asked >= T.soon) t.soon?.(); if (Date.now() - at < Math.min(wait, 1000)) await sleep(1000);
    }
  }
  // Ends a command there, also when the line is down now: then as soon as it is back, even after a restart here.
  halt(t) {
    if (!t.ends) { t.ends = true; this.keep(); this.tell(); } if (t.computer === 'here') { if (t.id) t.link.post('/stop', { id: t.id }).catch(() => {}); return; }
    if ((t.id || t.sent) && !(t.halting && t.halted === undefined)) t.halted = undefined, t.halting = t.link.steady(async () => { const { id } = t; const say = () => t.link.post('/stop', { id: t.id, key: t.key }); try { await say(); } catch (e) { if (e.status !== 404 || id || !t.id) throw e; await say(); } }, { over: w => w > T.after && Date.now() > t.until }).then(() => { t.halted = true; }, e => { t.halted = !broken(e); }); return t.halting;
  }
  // The whole way of a command. Its place in the list is kept until a stop has arrived there too.
  async whole(t) { try { const j = t.id ? null : await this.start(t); return j && j.state !== 'running' ? j : await this.follow(t); } finally { if (t.quiet) await t.halting; } }
  send(t, work) { // its result as a message to the chat
    const tell = text => { if (t.quiet || this.closed) return; this.hub.arrive(t.chat, { title: this.called(t), depth: t.depth, by: t.by, text: `$ ${t.command}\n\n${t.test ? `This belonged to the test "${t.test}". Uniroof was closed meanwhile, so there is no comparison, only this.\n\n` : ''}${text}` }); };
    return work.then(j => tell(this.report(this.called(t), j)), e => tell(e.message)).catch(e => console.error(e)).finally(() => this.drop(t));
  }
  // After a start of Uniroof: goes on with what was running when it ended.
  resume() {
    let l = []; try { l = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { return; } this.kept = l.length; const me = this;
    for (const t of l) {
      const c = this.s.list.find(c => c.id === t.computer); if (!c || this.jobs.has(t.key)) continue; try { this.hub.chat(t.chat); } catch { t.quiet = true; }
      if (t.by) { const { name, guest, ask, over } = t.by; const g = () => { const h = me.host; return !over && h && !h.paused.has(guest) && h.guests.find(g => g.id === guest); }; t.by = { name, guest, get ask() { const x = g(); return ask || !x || level(x.may).chats !== 'full'; }, get over() { const x = g(); return !x || !['use', 'full'].includes(level(x.may).chats); } }; } // the computer whose message set this going may have been shut out since
      this.hold(t, this.link(c)); if (t.quiet || t.ends) this.halt(t); if (t.quiet && !t.halting) { this.jobs.delete(t.key); continue; } this.send(t, this.whole(t));
    }
    this.keep(); this.tell();
  }
  later(chat, name, depth, by, work) { work.then(t => t && this.hub.arrive(chat.id, { title: name, depth, by, ...t }), e => this.hub.arrive(chat.id, { title: name, depth, by, text: `It stopped: ${e.message}` })).catch(() => {}); }
  stopChat(id) { for (const g of this.copies) if (g.chat === id) g.on = false; for (const j of this.jobs.values()) if (j.chat === id) { j.quiet = true; this.end(j); } }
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
    if (name === 'stop') { const t = this.job(c.id, a.job); if (!t) { await this.near(c, l => l.post('/stop', { id: a.job })); return 'Stopped.'; } const done = await Promise.race([Promise.resolve(this.halt(t)).then(() => true), sleep(20000)]); return done ? 'Stopped.' : `The line to ${c.name} is down. It is stopped there as soon as the line is back.`; }
    if (name === 'send') { const from = this.mine(chat, a.from); const to = String(a.to || path.basename(from)).replace(/\\/g, '/'); await this.may(chat, c, `copy files to ${c.name}`, `${from}\n→ ${to} in its shared folder`); const r = await this.copying(chat, c, (l, on) => this.copy(l, from, to, on)); return `Copied ${r.sent} file${r.sent === 1 ? '' : 's'} (${(r.bytes / 1e6).toFixed(1)} MB) to ${to} on ${c.name}; ${r.same} were already the same.`; }
    if (name === 'fetch') {
      const to = this.mine(chat, a.to || path.basename(a.from)); await this.may(chat, c, `copy files from ${c.name}`, `${a.from} in its shared folder\n→ ${to}`); return this.copying(chat, c, async (l, on) => { const all = await l.steady(() => l.post('/list', { path: a.from }), { over: w => !on() || w > T.meet }); if (!all.length) throw new Error(`There is nothing at ${a.from} on ${c.name}.`); await each(all, 4, f => { if (!on()) throw new Error('It was stopped.'); return l.fetch(f.path ? `${a.from}/${f.path}` : a.from, this.under(to, f.path), f.time, null, on); }); return `Copied ${all.length} file${all.length === 1 ? '' : 's'} to ${to}.`; });
    }
    if (name === 'screen') { await this.may(chat, c, `see the screen of ${c.name}`); const p = this.picture(await this.near(c, l => l.screen())); return { image: p.data.toString('base64'), type: p.type }; }
  }
  where(c, t) { // what is known of a command without asking there
    if (!t.id) return t.sent ? `The line to ${c.name} broke while the command was sent, so it is not known yet whether it runs there (${t.name}). Uniroof finds out as soon as the line is back; it starts only once.` : `Not started yet: ${c.name} cannot be reached at the moment (${t.name}). Uniroof keeps trying for ${Math.round(T.start / 60000)} minutes and starts it only once.`;
    return `${t.link.down ? `The line to ${c.name} is down at the moment; the command goes on there. Last known:\n\n` : ''}${this.report(c.name, t.last || { id: t.id, state: 'running', seconds: Math.round((Date.now() - t.asked) / 1000), out: '' })}`;
  }
  under(dir, rel) { if (!rel) return dir; const f = path.resolve(dir, rel); if (/[:\0]/.test(rel) || !f.startsWith(path.resolve(dir) + path.sep)) throw new Error('A file with an unusable name was left out.'); return f; }

  // --- the same test on several computers ------------------------------------------------------------------------
  async test(chat, a, depth, by) {
    const key = path.resolve(chat.cwd).toLowerCase(); const saved = this.s.tests[key]?.[slug(a.name)]; const given = Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined)); const t = { seconds: 60, pictures: [], collect: [], ...saved, ...given }; if (!t.start) throw new Error('Say how the game starts (start). It is remembered under this name for the next time.'); if (t.frame_rate) try { new RegExp(t.frame_rate); } catch { throw new Error('frame_rate is not a valid pattern.'); }
    const folder = t.folder ? this.mine(chat, t.folder) : null; if (folder && !fs.existsSync(folder)) throw new Error(`There is no ${folder}.`); if (folder && !fs.statSync(folder).isDirectory()) throw new Error('folder must be a folder.');
    let who = t.computers; if (!who?.length) { await this.refresh(); who = [HERE, ...this.s.list.filter(c => this.seen.get(c.id)?.online).map(c => c.name)]; } const on = [...new Set(who.map(w => String(w).trim().toLowerCase() === HERE ? null : this.find(w)))];
    const cmd = c => (c && this.seen.get(c.id)?.info?.platform === 'darwin' && t.start_mac) || t.start; for (const c of on) if (c) try { this.seen.set(c.id, { online: true, info: await this.near(c, l => l.post('/info')) }); } catch (e) { throw new Error(`${c.name} cannot be reached: ${e.message}`); }
    for (const c of on) await this.may(chat, c, `test "${t.name}" on ${c?.name || HERE}`, `${folder && c ? `Copies ${folder} there (only what changed)\n` : ''}${cmd(c)}\nRuns up to ${t.seconds} s${t.pictures.length ? `, pictures of the screen after ${t.pictures.join(', ')} s` : ''}${t.collect.length ? `\nBrings back ${t.collect.join(', ')}` : ''}`);
    (this.s.tests[key] ||= {})[slug(t.name)] = t; this.hub.store.save(); const out = path.join(this.dir, 'tests', `${slug(t.name)}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}`); const group = { quiet: false };
    this.later(chat, `Test "${t.name}"`, depth, by, Promise.all(on.map(c => this.one(chat, c, t, cmd(c), folder, path.join(out, slug(c?.name || HERE)), group, depth, by).catch(e => ({ name: c?.name || HERE, error: e.message })))).then(l => group.quiet ? null : this.compare(t, l, out)));
    return `Started on ${on.map(c => c?.name || HERE).join(', ')}. The comparison arrives here as a new message when all have ended. End your turn when you have nothing else to do.`;
  }
  async one(chat, c, t, command, folder, out, group, depth, by) {
    const name = c?.name || HERE; const link = c ? this.link(c) : new Here(folder || chat.cwd); const base = c && folder ? `tests/${slug(t.name)}` : '.'; const wait = { chat: chat.id, computer: c?.id || 'here', id: slug(t.name) + Math.random(), command: `Test "${t.name}": copying`, stop: () => { group.quiet = true; } }; this.jobs.set(wait, wait); this.tell();
    try {
      const copied = c && folder ? await this.copy(link, folder, base, () => !group.quiet) : null; if (group.quiet || wait.quiet) { group.quiet = true; return { name }; } const before = new Map((t.collect.length ? await link.steady(() => link.post('/list', { path: base })) : []).map(f => [f.path, `${f.size} ${f.time}`])); const info = await link.steady(() => link.post('/info'));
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
  // Closing Uniroof ends what its chats started elsewhere; a stop that does not get through now is sent at the next start. With the setting quit: 'go on' commands run on and their results arrive after the next start.
  async quit() {
    this.host?.stop(); const l = [...this.jobs.values()].filter(j => this.s.quit !== 'go on' || !j.key || j.test); for (const j of l) j.quiet = true; await Promise.race([Promise.all(l.map(j => this.end(j))), sleep(1500)]); await sleep(0);
    for (const j of l) if (j.halted) this.jobs.delete(j.key); this.keep(); this.closed = true; for (const x of this.links.values()) x.close();
  }
}
module.exports = { Computers, frames, glob };
