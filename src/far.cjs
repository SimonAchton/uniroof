'use strict';
// Windows onto another of the user's computers: its chats in the same window as one's own, and its screen.
const { BrowserWindow, dialog, protocol, screen } = require('electron'); const path = require('node:path'); const fs = require('node:fs'); const clips = require('./clip.cjs'); const { EVENTS } = require('./remote-chats.cjs'); const { PIECE } = require('./open.cjs');
const UI = path.join(__dirname, '..', 'ui'); const PRELOAD = path.join(__dirname, 'preload.cjs'); const LOST = 'The connection to that computer was lost.';
protocol.registerSchemesAsPrivileged(['uniroof-far', 'uniroof-film'].map(scheme => ({ scheme, privileges: { standard: true, secure: true, stream: true } }))); // pictures and films of chats there; films of chats here (open.cjs)

class Far {
  constructor({ computers, handle, dress, looks, icon, local, theme }) { // handle: which calls a window may make; dress: the locks every window of the app has; looks: its frame on this system; local: what a chats window does on this side
    Object.assign(this, { computers, handle, dress, looks, icon, local, theme }); this.open = new Map(); // `${kind} ${id}` -> { w, pipe }
    protocol.handle('uniroof-far', async q => {
      try { const u = new URL(q.url); const c = computers.s.list.find(c => c.id.startsWith(u.hostname)); if (u.hostname.length < 16 || !c) return new Response(null, { status: 404 }); const p = u.searchParams.get('p'); const film = /\.(mp4|webm)$/i.exec(p); const [, a, z] = /^bytes=(\d+)-(\d*)$/.exec(q.headers.get('range')) || [0, 0, '']; const from = Number(a);
        const r = await computers.link(c).request('GET', '/media?path=' + encodeURIComponent(p) + (film ? `&chat=${encodeURIComponent(u.searchParams.get('c') || '')}&from=${from}&most=${z ? Math.min(PIECE, z - from + 1) : PIECE}` : ''), undefined, { ms: 30000 }); const l = []; for await (const b of r) l.push(b); const b = Buffer.concat(l); if (film) return new Response(b, { status: 206, headers: { 'x-content-type-options': 'nosniff', 'content-type': 'video/' + film[1].toLowerCase(), 'accept-ranges': 'bytes', 'content-length': String(b.length), 'content-range': `bytes ${from}-${from + b.length - 1}/${r.headers['x-size']}` } }); return new Response(b, { headers: { 'x-content-type-options': 'nosniff', 'content-type': { png: 'image/png', gif: 'image/gif', webp: 'image/webp' }[p.split('.').pop().toLowerCase()] || 'image/jpeg' } }); } catch { return new Response(null, { status: 502 }); }
    });
  }
  closeAll(id) { for (const [k, v] of this.open) if (!id || k.endsWith(id)) v.w.destroy(); }
  front(key) { const v = this.open.get(key); if (!v) return false; if (v.w.isMinimized()) v.w.restore(); v.w.show(); v.w.focus(); return true; }
  // Keeps the connection of a window: tells why it was lost and comes back by itself when the other computer does.
  async hold(v, id, kind, ready) {
    const send = e => { if (!v.w.isDestroyed()) v.w.webContents.send('event', e); }; let first = true;
    const again = v.again = async () => {
      if (v.w.isDestroyed() || v.trying || v.pipe?.open) return; v.trying = true; clearTimeout(v.timer); let refused = false, why = LOST;
      try {
        const c = this.computers.get(id); const p = await this.computers.on(c, l => l.live(kind)); if (v.w.isDestroyed()) return p.close(); v.pipe = p; v.trying = false; let said = false;
        p.on('close', () => { if (v.pipe !== p) return; v.pipe = null; v.lost?.(); if (!v.w.isDestroyed()) { send({ type: 'lost', text: v.why || LOST, refused: !!v.why }); v.timer = setTimeout(again, v.why ? 15000 : 1500); v.why = null; } });
        p.on('message', m => { if (m.error && !m.reply) { v.why = m.error; return p.close(); } if (m.hello) { said = true; ready(m.hello, first, send); first = false; } else if (said) v.message?.(m, send); }); p.on('bytes', b => v.bytes?.(b, send)); return;
      } catch (e) { refused = e.status === 403 || e.status === 404; why = e.message; } v.trying = false; send({ type: 'lost', text: why, refused }); v.timer = setTimeout(again, refused ? 15000 : 3000);
    };
    v.w.on('closed', () => { clearTimeout(v.timer); v.pipe?.close(); }); await again();
  }
  size(w, h) { const { workArea: a } = screen.getPrimaryDisplay(); return { width: Math.min(w, a.width - 60), height: Math.min(h, a.height - 60) }; }

  async chats(id, chat) { // chat: opens at this one
    const c = this.computers.get(id); const key = 'chats ' + id; if (this.front(key)) { if (chat) this.open.get(key).w.webContents.send('event', { type: 'open', id: chat }); return; } const w = new BrowserWindow({ ...this.size(1200, 820), minWidth: 720, minHeight: 480, title: `${c.name} – Uniroof`, autoHideMenuBar: true, show: false, ...this.looks(), webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, spellcheck: false } });
    const v = { w, hello: null }; this.open.set(key, v); w.on('closed', () => this.open.delete(key)); let seq = 0; const calls = new Map(); const sent = new Map(); const mine = chat ? { last: { chat } } : {}; // mine: what this window remembers by itself
    const far = (name, ...args) => new Promise((ok, bad) => { if (!v.pipe || !v.hello) return bad(new Error(LOST)); const n = ++seq; calls.set(n, { ok, bad }); v.pipe.say({ id: n, name, args }); });
    const upload = async l => { const out = []; for (const f of l || []) { if (f.there) { out.push({ path: f.path, name: f.name }); continue; } if (!sent.has(f.path)) { const s = fs.statSync(f.path); if (!s.isFile()) throw new Error(`${f.name} is a folder. Only files can be attached here.`); if (s.size > 200e6) throw new Error(`${f.name} is larger than 200 MB.`); const r = await this.computers.link(this.computers.get(id)).request('POST', '/attach?name=' + encodeURIComponent(f.name || path.basename(f.path)), undefined, { stream: fs.createReadStream(f.path), ms: 120000 }); sent.set(f.path, r.path); } out.push({ path: sent.get(f.path), name: f.name }); } return out; };
    const none = { list: [], host: { guests: [], running: [], addresses: [], views: [], asking: [] } }; const { act, state, saveImage, setting } = this.local;
    const own = {
      init: async () => { const i = await far('init'); const { theme, colors } = this.theme(); return { ...i, settings: { ...i.settings, theme, colors, ...mine }, window: state(w), far: { name: this.computers.get(id).name, key: id.slice(0, 40), may: v.hello.may } }; },
      accounts: () => [], computers: () => none, setting: (k, x) => { if (k === 'theme' || k === 'colors') return setting(k, x); if (k === 'mode') return; mine[k] = x; }, window: what => act(w, what), quit: () => w.close(), saveImage, again: x => x ? far('again', x) : v.again(),
      pickFiles: async () => (await dialog.showOpenDialog(w, { properties: ['openFile', 'multiSelections'] })).filePaths.map(p => ({ path: p, name: path.basename(p) })),
      send: async (chat, text, l) => far('send', chat, text, await upload(l)), sendProject: async (p, text, l, to) => far('sendProject', p, text, await upload(l), to),
    };
    this.dress(w, true); this.handle(w, (name, args) => Object.hasOwn(own, name) ? own[name](...args) : far(name, ...args)); w.once('ready-to-show', () => w.show());
    v.lost = () => { v.hello = null; for (const x of calls.values()) x.bad(new Error(LOST)); calls.clear(); };
    v.message = (m, send) => { if (m.reply) { const x = calls.get(m.reply); calls.delete(m.reply); if (m.error) x?.bad(Object.assign(new Error(m.error), { code: m.code })); else x?.ok(m.value); } else if (EVENTS.includes(m.type)) send(m); };
    let up; const page = new Promise(r => { up = r; }); const load = () => !w.isDestroyed() && w.loadFile(path.join(UI, 'index.html')).catch(() => {}); // the page starts with init, so it waits for the connection
    const stop = setTimeout(() => up(), 9000); this.hold(v, id, 'chats', hello => { v.hello = hello; load(); up(); }).then(() => { if (!v.pipe) up(); }); await page; clearTimeout(stop); if (!v.hello && !w.isDestroyed()) { w.destroy(); throw new Error(await this.reason(id, 'chats')); }
  }
  async reason(id, kind) { try { const p = await this.computers.on(this.computers.get(id), l => l.live(kind)); p.close(); return 'It did not answer in time. Try again.'; } catch (e) { return e.message; } }

  async screen(id) {
    const c = this.computers.get(id); const key = 'screen ' + id; if (this.front(key)) return; const w = new BrowserWindow({ ...this.size(1280, 780), minWidth: 480, minHeight: 320, title: c.name, autoHideMenuBar: true, icon: this.icon, backgroundColor: '#000000', webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, backgroundThrottling: false } });
    const v = { w }; this.open.set(key, v); w.on('closed', () => { clip.set(false); this.open.delete(key); }); this.dress(w);
    const clip = new clips.Clip({ board: clips.board(), say: m => v.pipe?.say(m), note: text => { if (!w.isDestroyed()) w.webContents.send('event', { type: 'note', text }); }, ms: 0 }); w.on('focus', () => clip.look()); // what is copied here goes there when this window is used again, not while one works elsewhere
    const both = on => { v.pipe?.say({ clipboard: !!on }); clip.set(on && v.pipe, 'before'); }; v.lost = () => clip.set(false); w.setMenu(null);
    this.handle(w, (name, [m]) => { if (name === 'again') return v.again(); if (name === 'input' && m && typeof m === 'object' && 'clipboard' in m) return both(m.clipboard); if (name === 'input' && m && typeof m === 'object' && !m.clip) return v.pipe?.say(m); throw new Error('Not allowed.'); });
    w.webContents.session.setPermissionRequestHandler((x, p, cb) => cb(p === 'clipboard-sanitized-write' || p === 'fullscreen' || p === 'keyboardLock')); w.webContents.on('before-input-event', (e, i) => { if (i.alt && i.key === 'F4') e.preventDefault(); }); // goes to the other computer; this window has its own close button
    v.message = (m, send) => { if (m.clip) clip.take(m.clip); if (m.note) send({ type: 'note', text: m.note }); }; v.bytes = (b, send) => send({ type: 'picture', data: b });
    await w.loadFile(path.join(UI, 'screen.html')); await this.hold(v, id, 'screen', (h, first, send) => send({ type: 'hello', name: this.computers.get(id).name, control: !!h.control, clip: !!h.clip, screens: h.screens || [], on: h.on }));
  }
}
module.exports = { Far };
