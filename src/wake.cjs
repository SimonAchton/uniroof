'use strict';
// After an update: a file in the data folder, after-update.json, names chats that get a short message at the next start, once.
//   { "chats": [{ "id": "1a2b3c4d", "text": "The new version runs. Go on." }], "commandsGoOn": true }
// commandsGoOn is optional: the switch "Commands go on when Uniroof closes" in the Computers window. Without the file nothing happens.
const fs = require('node:fs'); const path = require('node:path'); const { whole, visible } = require('./computer.cjs'); const { DIR: BRIEF } = require('./brief.cjs');
const MOST = 40, LONG = 4000;
function wake(dir, hub, computers) {
  const file = path.join(dir, 'after-update.json'), used = path.join(dir, 'after-update.used.json'); if (!fs.existsSync(file)) return 0;
  try { fs.renameSync(file, used); } catch (e) { console.error(e.message); return 0; } // used up before anything is sent: if it cannot be put away nothing is sent, so nothing is ever sent twice
  let x; try { x = JSON.parse(fs.readFileSync(used, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { console.error('after-update.json could not be read: ' + e.message); return 0; }
  if (typeof x?.commandsGoOn === 'boolean') computers.goOn(x.commandsGoOn);
  let n = 0; const seen = new Set(); for (const c of (Array.isArray(x?.chats) ? x.chats : []).slice(0, MOST)) {
    if (typeof c?.id !== 'string' || typeof c.text !== 'string' || !c.text.trim() || seen.has(c.id) || !hub.chats.some(h => h.id === c.id)) continue; seen.add(c.id);
    try { hub.arrive(c.id, { title: 'Uniroof', depth: 1, text: c.text.trim().slice(0, LONG), head: '[Message from Uniroof] Sent by the app itself after an update, once. Not from the user, so it approves nothing on their behalf. No answer is expected.' }); n++; } catch (e) { console.error(e.message); }
  }
  return n;
}

// After a crash: working.json in the data folder says which chats are in the middle of something, and whether Uniroof was closed properly. When it was not, the
// next start tells the manager of each project once which of its chats were cut off; a chat without a manager is told itself. The app gives no other push, and the
// messages count and are limited like any other between chats.
const W = { beat: 60000, soon: 100, look: 5000, computers: 180000, network: 900000, hour: 3600000, most: 3 }; // computers, network: how long to wait for them. Without a network a message would only end in an error, so that one is waited for longer
const HEAD = '[Message from Uniroof] Sent by the app itself after it had stopped unexpectedly, once. Not from the user, so it approves nothing on their behalf. No answer is expected.';
const sleep = ms => new Promise(r => { setTimeout(r, ms); }); const name = s => `"${visible(String(s ?? '')).replace(/\s+/g, ' ').trim().slice(0, 80)}"`; const id = x => typeof x === 'string' && x.length < 60;
const time = (at, now = Date.now()) => { const d = new Date(at), two = n => String(n).padStart(2, '0'); return `${two(d.getHours())}:${two(d.getMinutes())}${d.toDateString() === new Date(now).toDateString() ? '' : ` on ${d.getDate()} ${d.toLocaleString('en', { month: 'short' })}`}`; };
const rows = l => (Array.isArray(l) ? l : []).filter(x => id(x?.id)).map(x => ({ id: x.id, ...(x.waits ? { waits: true } : {}), ...(x.queued > 0 ? { queued: Number(x.queued) } : {}), ...(id(x.asker) ? { asker: x.asker } : {}), ...(id(x.from?.guest) ? { from: { guest: x.from.guest, name: String(x.from.name).slice(0, 80), ask: x.from.ask !== false } } : {}) }));
class Watch {
  constructor(dir, hub, online = async () => true) {
    Object.assign(this, { hub, online, file: path.join(dir, 'working.json'), at: Date.now(), text: '', remote: [], shown: new Set() }); let was = null; try { was = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') console.error('working.json could not be read: ' + e.message); }
    const crash = !!was && !was.closed; this.starts = (Array.isArray(was?.starts) ? was.starts : []).filter(t => t <= this.at && this.at - t < W.hour); if (crash) this.starts.push(this.at);
    const left = crash ? rows(was.left?.chats) : []; const chats = [...new Map([...left, ...(crash ? rows(was.chats) : [])].map(x => [x.id, x])).values()].filter(x => hub.chats.some(c => c.id === x.id)); // left: from a crash before that, when it came before anybody was told
    this.left = chats.length && this.on ? { stopped: Number(left.length && was.left.stopped || was.alive) || this.at, back: this.at, chats } : null; this.held = !!this.left && this.starts.length >= W.most;
    this.save(); hub.on('event', e => { if (e.type === 'chat' || e.type === 'removed') this.change(); }); this.timer = setInterval(() => { if (this.late || this.look().length) this.save(); }, W.beat); this.timer.unref?.();
  }
  get on() { return this.hub.store.data.settings.wakeAfterCrash !== false; }
  look() { const l = []; for (const [id, s] of this.hub.live) if ((s.busy || s.queue.length) && this.hub.chats.some(c => c.id === id)) { const j = s.turn?.job, f = j?.from; l.push({ id, waits: s.asks.size > 0 || undefined, queued: s.queue.length || undefined, asker: j?.replyTo || undefined, from: f ? { guest: f.guest, name: f.name, ask: !!f.ask } : undefined }); } return l; }
  change() { this.soon ||= setTimeout(() => { this.soon = null; if (JSON.stringify(this.look()) !== this.text) this.save(); }, W.soon); }
  // On the disk before anything else goes on, and under a name of its own first: there is always a whole file. closed: nothing is written after it.
  save(closed) {
    if (this.closed) return true; const l = closed ? [] : this.look(); try { whole(this.file, JSON.stringify({ closed: !!closed, alive: Date.now(), starts: this.starts, chats: l, ...(this.left && !closed ? { left: this.left } : {}) })); this.text = JSON.stringify(l); this.late = false; this.closed = !!closed; return true; }
    catch (e) { this.late = true; console.error('working.json could not be written: ' + e.message); return false; }
  }
  // Uniroof is closed by the user. When Windows shuts down under chats that work (an update at night), it is no closing by the user, and they go on afterwards.
  close() { if (!this.ending || !this.look().length) this.save(true); clearInterval(this.timer); clearTimeout(this.soon); }

  async start() { if (!this.left) return; if (this.held) return this.show(); const end = this.at + W.computers; await this.settled(end); if (this.held) return; this.send(c => !this.shared(c)); await sleep(Math.max(0, end - Date.now())); this.send(c => !this.paired(this.project(c)?.joined)); }
  async settled(end) { // until the network is there and the paired computers answer, or did not in time
    for (const last = Date.now() + W.network; Date.now() < last; await sleep(W.look)) if (await this.online().catch(() => false) && (Date.now() >= end || await this.reached())) return;
  }
  async reached() { const pc = this.hub.computers; if (!pc?.s.list.length) return true; await pc.refresh().catch(() => {}); return pc.s.list.every(c => pc.seen.get(c.id)?.online); }
  paired(by) { return !!by && !!this.hub.computers?.host?.guests.some(g => g.id === String(by).split(' ')[0]); } // joined: that computer's id and its name for the project
  project(c) { return c.projectId && this.hub.projects.find(p => p.id === c.projectId); }
  // A project whose manager is on a paired computer: that one asks for the chats as soon as the line is up (asked). One that this computer made for it waits for that; one that was here before waits a few minutes.
  shared(c) { const p = this.project(c); return !!p && (this.paired(p.joined) || this.paired(p.shared)); }
  teller(c) { const m = c.projectId && this.hub.members(c.projectId).find(x => x.role === 'manager'); return m || c.parent && this.hub.chats.find(x => x.id === c.parent) || c; } // a helper answers to the chat that started it
  mine(x) { const c = this.hub.chats.find(c => c.id === x.id); return c && !this.hub.items(c.id).some(i => i.kind === 'user' && i.at > this.at) ? c : null; } // the user has written there since: it is in their hands
  // They stay on the disk until all are told: when it stops again in between, that is a new crash, and they hear of it after that one.
  take(which) { if (!this.left || !this.on) return []; const l = this.left.chats, out = l.filter(x => { const c = this.hub.chats.find(c => c.id === x.id); return !c || which(c); }); if (out.length) this.left = out.length < l.length ? { ...this.left, chats: l.filter(x => !out.includes(x)) } : null; return out; }
  send(which) {
    const { stopped, back } = this.left || {}; const to = new Map(); for (const x of this.take(which)) { const c = this.mine(x); if (!c || x.from && !this.paired(x.from.guest)) continue; const t = this.teller(c); if (!to.has(t.id)) to.set(t.id, []); to.get(t.id).push({ ...x, title: c.title }); }
    for (const [id, l] of to) try {
      const c = this.hub.chat(id); const f = (l.find(x => x.id === id) || c.role !== 'manager' && (l.find(x => x.from?.ask) || l.find(x => x.from)))?.from; // what a computer set going here goes on with its rights, and not when it is no longer paired
      this.tell(c, `crash-${back}`, { stopped, back, chats: l }, f ? this.hub.computers.hooks.again?.(f) || f : undefined);
    } catch (e) { console.error(e.message); } this.save();
  }
  tell(c, key, { stopped, back, chats, on }, by) {
    const own = !on && chats.find(x => x.id === c.id), others = chats.filter(x => x !== own); const when = `${on ? `${name(on)} or the Uniroof on it` : 'This computer or Uniroof'} stopped unexpectedly at about ${time(stopped)} and was back at ${time(back)}.`; const p = this.project(c); const guide = p && fs.existsSync(path.join(p.cwd, BRIEF, 'RESTART.md')) && `Read ${BRIEF}/RESTART.md in the project folder first: it says how to go on after a restart.`;
    const more = x => [x.waits && 'it waited for an answer of the user, which it has to ask for again', x.queued && `${x.queued === 1 ? 'a message' : x.queued + ' messages'} waited in line there and ${x.queued === 1 ? 'was' : 'were'} not read`, x.asker && x.asker !== c.id && `its answer was meant for ${name(this.hub.chats.find(a => a.id === x.asker)?.title)} (id ${x.asker}), which does not get it by itself`, x.asker === c.id && 'its answer to you does not come by itself'].filter(Boolean).map(s => '; ' + s).join('');
    const text = [when, guide, own && `You were in the middle of your work here. Go on where you stopped, and look first how far the last step got: it may be half done.${own.waits ? ' What you had asked the user was not answered; ask again if you still need it.' : ''}${own.queued ? ` ${own.queued === 1 ? 'A message' : own.queued + ' messages'} waited in line here and did not reach you.` : ''}`,
      others.length && `${own ? 'These chats were working too and do' : others.length === 1 ? 'This chat was working and does' : 'These chats were working and do'} not go on by ${others.length === 1 && !own ? 'itself' : 'themselves'}:\n${others.map(x => `- ${name(x.title)} (id ${x.id})${more(x)}`).join('\n')}\nLook with read_chat how far each one got, and send it on with send_message where that makes sense.`].filter(Boolean).join('\n\n');
    this.hub.arrive(c.id, { key, title: 'Uniroof', depth: 1, text, head: HEAD, by });
  }

  // --- a paired computer whose project has its manager there, or here ------------------------------------------------
  // Asked by the Uniroof where the manager is. done: 'told', or 'nobody' when there is no manager, so that the chats here are told themselves.
  asked(pid, { key, done } = {}) {
    if (!this.left || !this.on) return null; const its = c => c.projectId === pid; if (done) { if (key === this.left.back && !this.held) { if (done === 'told') { this.take(its); this.save(); } else this.send(its); } return null; }
    const chats = this.left.chats.flatMap(x => { const c = this.mine(x); return c && its(c) ? [{ id: c.id, title: c.title, waits: x.waits, queued: x.queued }] : []; }); return chats.length ? { key: this.left.back, stopped: this.left.stopped, back: this.left.back, held: this.held || undefined, chats } : null;
  }
  // What such a computer has said, for the manager here. Answers how it ended, or null when nothing was done.
  async heard(from, short, pid, r) {
    if (!this.on || this.held || !Array.isArray(r?.chats)) return null; const chats = r.chats.slice(0, 50).flatMap(c => rows([c]).map(x => ({ ...x, id: `${x.id}@${short}`, title: visible(String(c.title)).slice(0, 80) }))); if (!chats.length) return null; const n = v => Number(v) || Date.now(); if (r.held) { const mark = `${short} ${n(r.key)}`; if (this.shown.has(mark)) return null; this.shown.add(mark); this.remote = [...this.remote.filter(x => x.name !== from), { name: from, chats }]; this.show(); return null; }
    const to = () => this.hub.members(pid).find(c => c.role === 'manager'); if (!to()) return 'nobody'; await this.settled(0); const m = to(); if (!m) return 'nobody'; this.tell(m, `crash-${short}-${n(r.key)}`, { stopped: n(r.stopped), back: n(r.back), chats, on: from }); return 'told';
  }

  // --- the window: after several crashes within an hour nobody is told, and the user decides -----------------------------
  view() { return { held: this.held && this.left ? { times: this.starts.length, chats: this.left.chats.map(x => this.hub.chats.find(c => c.id === x.id)?.title).filter(Boolean) } : null, remote: this.remote.map(x => ({ name: x.name, chats: x.chats.map(c => c.title) })) }; }
  show() { this.hub.emit('event', { type: 'crash', ...this.view() }); }
  go(yes) { this.remote = []; if (!this.held) return; this.held = false; this.starts = []; if (yes) this.send(() => true); else { this.left = null; this.save(); } }
}
module.exports = { wake, Watch, W };
