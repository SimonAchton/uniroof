'use strict';
const { app, BrowserWindow, ipcMain, dialog, protocol, shell, Notification, nativeTheme, nativeImage, Menu, net } = require('electron'); const dns = require('node:dns').promises;
const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os');
// The app was called Switchboard until 21 Dec 2026 (briefly Trilume): its folders keep being used until ones with the new name exist, so no chat loses its path.
const prefer = (now, was) => fs.existsSync(now) || !fs.existsSync(was) ? now : was;
const DATA = process.env.UNIROOF_DATA || prefer(path.join(os.homedir(), '.uniroof'), path.join(os.homedir(), '.switchboard'));
app.setPath('userData', path.join(DATA, 'window')); app.setAppUserModelId('Uniroof');
const { search, Index } = require('./search.cjs'); const brief = require('./brief.cjs'); const { Guard, guide: blocked } = require('./blocks.cjs'); const copies = require('./copies.cjs'); const { instructions } = require('./peer-tools.cjs'); const { Handover } = require('./handover.cjs'); const { Store } = require('./store.cjs'); const { Hub, NAMES, uid } = require('./hub.cjs'); const { Claude } = require('./claude.cjs'); const { Codex } = require('./codex.cjs'); const { PeerHttp } = require('./mcp-http.cjs'); const { Acp } = require('./acp.cjs'); const agentKit = require('./agents.cjs'); const { Accounts } = require('./accounts.cjs'); const { Router } = require('./router.cjs'); const { Terminals } = require('./panes/terminal.cjs'); const { Browser } = require('./panes/browser.cjs'); const files = require('./panes/files.cjs');
const { Spend } = require('./spend.cjs'); const { shape, state, act } = require('./shape.cjs'); const { Program } = require('./claude-program.cjs'); const { Computers } = require('./computers.cjs'); const { tell } = require('./approvals.cjs'); const { Far } = require('./far.cjs'); const { Team } = require('./team.cjs'); const { share, Sign } = require('./share.cjs'); const remoteChats = require('./remote-chats.cjs'); const { wake, Watch } = require('./wake.cjs'); const { opens, show: showFilm } = require('./open.cjs');
const { Updates } = require('./updates.cjs'); const VERSION = require('../package.json').version;
const { WIN, MAC, fold, fullPath, endAll } = require('./platform.cjs');

const callers = new Map(); // which calls each window may make
const touched = new Map(); let from = null; // the last real click or key in each window, and the window whose call is being taken: for approvals.log
let win, hub, peer, program, updates, far, sign, sure = false; // sure: the user chose to quit although chats are working
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(start).catch(e => { dialog.showErrorBox('Uniroof could not start', e.stack || e.message); app.quit(); });
}

let index;
// Turns of a chat wait while its folder is being set up or put back.
const hold = (id, work) => { const p = work.catch(() => {}).finally(() => hub.ready.delete(id)); hub.ready.set(id, p); };
const commandsFor = root => ({ setup: '', cleanup: '', ...hub.store.data.settings.copies?.[fold(root)] });
// Windows: see-through, drawn round by the page. macOS: the system's own window with its buttons over the page. Linux: a plain window with the page's buttons.
const ICON = path.join(__dirname, '..', 'ui', WIN ? 'icon.ico' : 'icon.png'); const paper = () => nativeTheme.shouldUseDarkColors ? '#1e1e1e' : '#ffffff';
const looks = () => WIN ? { transparent: true, frame: false, icon: ICON, backgroundColor: '#00000000' } : MAC ? { titleBarStyle: 'hidden', trafficLightPosition: { x: 20, y: 24 }, backgroundColor: paper() } : { frame: false, icon: ICON, backgroundColor: paper() };
// No Close in the Mac's Window menu: closing the window quits the app, and Cmd+W is pressed too easily for that.
const menus = () => [...(MAC ? [{ role: 'appMenu' }] : []), { role: 'editMenu' }, { label: 'View', submenu: [{ role: 'reload' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { role: 'togglefullscreen' }, { role: 'toggleDevTools' }] }, ...(MAC ? [{ label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }] }] : [])];
const ticks = p => { const l = p.brief && brief.watch(p.cwd, p.ticks); if (l) { p.ticks = l; hub.store.save(); } }; // the day each piece was first seen ticked
async function start() {
  await fullPath();
  hub = new Hub(new Store(DATA)); hub.log = o => tell(DATA, o); hub.ready = new Map(); hub.keeper = new Guard(hub, path.join(DATA, 'blocks')); peer = new PeerHttp(hub); await peer.start(); index = new Index(path.join(DATA, 'search'), process.env.UNIROOF_HISTORY); if (!process.env.UNIROOF_DATA) setTimeout(() => index.update().catch(() => {}), 8000); // builds quietly after start-up
  require('./pictures.cjs').dir = path.join(DATA, 'attachments', 'earlier'); const own = path.join(DATA, 'accounts'); program = new Program(DATA); hub.providers = { claude: new Accounts(hub, 'claude', own, a => new Claude(hub, DATA, a, program)), gpt: new Accounts(hub, 'gpt', own, a => new Codex(hub, peer, a)) };
  Accounts.tidy(own, hub.providers); hub.router = new Router(hub); for (const a of agentKit.catalogue(hub.store.data.settings)) addAgent(a);
  instructions.extra = c => { const p = c.projectId && hub.projects.find(x => x.id === c.projectId); return p?.brief && brief.state(p.cwd) ? brief.guide(p.name, path.join(p.cwd, brief.DIR), c.role === 'manager', brief.has(p.cwd, 'HUB.md'), brief.page(path.join(DATA, 'hubs'), c, p)) : ''; };
  const guide = instructions.extra; instructions.extra = c => { const l = hub.dirs(c); return guide(c) + (hub.team?.guide(c) || '') + blocked(hub.keeper.list(c)) + (l.length ? `\n\nBesides the chat's own folder, the user gave this chat access to these folders:\n${l.map(d => '- ' + d).join('\n')}` : ''); };
  protocol.handle('uniroof-film', q => showFilm(hub, q)); hub.terminals = new Terminals(hub); hub.browser = new Browser(hub, () => win); hub.computers = new Computers(hub, DATA, small); hub.handover = new Handover(hub, mode); hub.spend = new Spend(hub, DATA); hub.team = new Team(hub, DATA); hub.crash = new Watch(DATA, hub, online); hub.app = { agents: agentList, folder, set: (k, v) => { API.setting(k, v); hub.emit('event', { type: 'settings', key: k, value: v }); }, setAgent: API.setAgent, addBrief: API.addBrief, hostSet: API.hostSet, hostLevel: API.hostLevel, computerRemove: API.computerRemove }; hub.on('used', used); far = new Far({ computers: hub.computers, handle: allowed, dress, looks, icon: ICON, local: { act, state, saveImage: (...a) => API.saveImage(...a), setting: (...a) => API.setting(...a) }, theme: () => hub.store.data.settings });
  hub.computers.hooks = { ...remoteChats.chats(hub, API, DATA), screen: share, control: true }; sign = new Sign(w => allowed(w, name => { if (name !== 'hostStop') throw new Error('Not allowed.'); return API.hostStop(); })); hub.on('event', e => { if (e.type === 'computers') sign.set(e.state.host.views.filter(v => v.kind !== 'chats' && v.kind !== 'team' && !(v.peek && e.state.host.running.some(j => j.by === v.name))).map(v => ({ name: v.name, control: v.kind === 'control' }))); }); Promise.resolve(hub.computers.s.host && hub.computers.setHost(true)).catch(e => console.error(e)).then(() => hub.computers.resume()); hub.on('closed', id => { hub.terminals.closeOwner(id); hub.browser.close(id); });
  updates = newVersions(); nativeTheme.themeSource = hub.store.data.settings.theme || 'system';
  hub.on('event', e => { if (win && !win.isDestroyed()) win.webContents.send('event', e); }); hub.team.start();
  const asked = new Map(); hub.on('attention', c => { const n = notify(c, 'Needs your answer'); if (n) asked.set(c.id, n); }); hub.on('answered', c => { asked.get(c.id)?.close(); asked.delete(c.id); });
  hub.on('turn-end', c => { const p = c.projectId && hub.projects.find(x => x.id === c.projectId); if (p?.brief) { try { ticks(p); } catch { /* unreadable just now */ } hub.emit('event', { type: 'board', id: p.id }); } });
  hub.on('turn-end', (c, r) => { if (!r.stopped && !r.more) notify(c, r.error ? 'Something went wrong' : 'Finished'); });
  Menu.setApplicationMenu(Menu.buildFromTemplate(menus()));
  const b = hub.store.data.settings.bounds || { width: 1280, height: 860 };
  win = new BrowserWindow({ ...b, minWidth: 740, minHeight: 480, title: 'Uniroof', autoHideMenuBar: true, show: false, ...looks(),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false } });
  dress(win, true); allowed(win, (name, args) => { if (!Object.hasOwn(API, name)) throw new Error('Not allowed.'); return API[name](...args); }); win.once('ready-to-show', () => win.show()); win.on('closed', () => { sign.set([]); far.closeAll(); win = null; app.quit(); }); // also ends what other computers have open here
  win.webContents.session.setPermissionRequestHandler((_, p, cb) => cb(p === 'clipboard-sanitized-write' || p === 'fullscreen'));
  let stuck = false; win.on('unresponsive', () => { stuck = true; }); win.on('responsive', () => { stuck = false; });
  win.on('close', e => {
    const busy = hub.list().filter(c => c.busy || c.queued); // queued: also what waits to be tried again after the disk was full; the window asks in a card of its own; only a window that hangs cannot
    if (busy.length && updates.closing && !updates.force && !win.webContents.isCrashed() && !stuck) return e.preventDefault(); // an update waits until they are done; its own notice says so
    if (busy.length && !sure && !updates.force && !win.webContents.isCrashed() && !stuck) { e.preventDefault(); if (win.isMinimized()) win.restore(); win.show(); win.focus(); win.webContents.send('event', { type: 'quit', chats: busy.map(c => ({ title: c.title, helper: !!c.parent })) }); return; }
    if (!win.isMaximized() && !win.isMinimized()) hub.store.data.settings.bounds = win.getBounds();
  });
  await win.loadFile(path.join(__dirname, '..', 'ui', 'index.html')); setTimeout(() => { if (win && !win.isDestroyed() && !win.isVisible() && !win.isMinimized()) win.show(); }, 5000); // also when nothing was painted yet, as behind a locked screen
  win.on('session-end', () => { hub.crash.ending = true; }); wake(DATA, hub, hub.computers); updates.start(); hub.crash.start().catch(e => console.error(e));
}
// A test run asks GitHub nothing; it may name a server of its own in UNIROOF_UPDATES.
function newVersions() {
  const own = process.env.UNIROOF_DATA, test = own && process.env.UNIROOF_UPDATES; const none = { closing: false, view: () => ({ state: 'none', now: VERSION }), start() {}, check: async () => none.view(), get: async () => {}, restart: async () => {}, cancel() {}, seen() {}, set() {}, page: 'https://github.com/SimonAchton/uniroof/releases' }; if (!app.isPackaged && !test) return none;
  return new Updates({ data: DATA, version: VERSION, folder: path.dirname(process.execPath), can: WIN && process.arch === 'x64' && app.isPackaged, on: () => (!own || !!test) && hub.store.data.settings.updates !== false, claude: () => program.ready, cleaned: () => program.tidy(), tell: v => hub.emit('event', { type: 'update', ...v }),
    busy: () => hub.list().filter(c => c.busy || c.queued).length + (hub.computers.host?.worker.running().length || 0), ...(test ? { source: { ask: test + '/latest', files: test + '/' }, extra: ['-Data', DATA, '-Port', String(process.env.UNIROOF_PORT || 47616), '-FreeGB', '0.5'] } : {}) });
}
// Right after a start the network may not be there yet. The names are those of the services the chats use anyway; one is enough.
const online = async () => net.isOnline() && Promise.any(['api.anthropic.com', 'chatgpt.com'].map(h => dns.lookup(h))).then(() => true, () => false);
// Every window stays on its own page, opens links in the user's browser, and may only make the calls given to it.
function dress(w, round) { const { webContents: x } = w; if (round) { shape(w, s => x.send('event', { type: 'window', ...s })); if (!WIN) { const paint = () => w.setBackgroundColor(paper()); nativeTheme.on('updated', paint); w.on('closed', () => nativeTheme.off('updated', paint)); } } x.setWindowOpenHandler(({ url }) => { external(url); return { action: 'deny' }; }); x.on('will-navigate', (e, url) => { if (url !== x.getURL()) { e.preventDefault(); external(url); } }); }
function allowed(w, run) { const { id } = w.webContents; callers.set(id, run); w.webContents.on('input-event', (_, i) => { const what = /^mouse(Down|Up)$/.test(i.type) ? 'mouse' : /key(Down|Up)$/i.test(i.type) ? 'keyboard' : /^(touch|gestureTap)/.test(i.type) ? 'touch' : null; if (what) touched.set(id, { what, at: Date.now() }); }); w.on('closed', () => { callers.delete(id); touched.delete(id); }); }
app.on('window-all-closed', () => app.quit());
// Everything is saved and every program we started is ended, then the process stops at once: waiting for the system to tidy up shells can hang and would block the next start.
let leaving = false;
app.on('will-quit', async e => {
  if (!hub || leaving) return; leaving = hub.closing = true; e.preventDefault(); hub.crash?.close(); hub.spend.flush(); hub.store.flush(); const pids = [...hub.providers.gpt.pids(), ...hub.terminals.pids(), ...Object.values(hub.providers).filter(x => x instanceof Acp).flatMap(x => x.pids())].filter(Boolean);
  const kill = endAll(pids);
  hub.providers.claude.closeAll(); peer.stop(); hub.team.quit(); const others = hub.computers.quit(); await Promise.race([Promise.all([kill, others, ...hub.browser.sessions().map(s => { s.flushStorageData(); return s.cookies.flushStore(); })]).catch(() => {}), new Promise(r => setTimeout(r, 3000))]);
  hub.store.flush(); process.kill(process.pid, 'SIGKILL');
});

// Pictures of a screen are made smaller before an AI looks at them.
function small(b) { const i = nativeImage.createFromBuffer(b); if (i.isEmpty()) throw new Error('The picture of the screen could not be read.'); return { data: (i.getSize().width > 1568 ? i.resize({ width: 1568, quality: 'best' }) : i).toJPEG(85), ext: '.jpg', type: 'image/jpeg' }; }
let usedAt = 0; function used(e) { // another computer does something here: the window shows it, and a notice when the window is not in front
  if (e.type === 'ask' && win && !win.isFocused() && Notification.isSupported()) { const n = new Notification({ title: `${e.name} wants to run a command here`, body: e.command.slice(0, 200) }); n.on('click', () => { win.show(); win.focus(); }); n.show(); return; }
  const text = { views: e.opened && `${e.name} ${{ chats: 'opened your chats', screen: 'sees this screen', control: 'controls this computer' }[e.opened]}`, paired: `Paired with ${e.name}`, run: `${e.name} runs a command here`, screen: `${e.name} took a picture of this screen`, work: `${e.name} gave work to “${e.title}” here`, files: `${e.count} file${e.count > 1 ? 's' : ''} came from ${e.name}` }[e.type]; if (!text) return; if (e.type !== 'run') hub.emit('event', { type: 'used', text }); if (e.type === 'files') return;
  if (win && !win.isFocused() && Date.now() - usedAt > 600000 && Notification.isSupported()) { usedAt = Date.now(); const n = new Notification({ title: 'Uniroof', body: text }); n.on('click', () => { win.show(); win.focus(); }); n.show(); }
}
function external(url) { if (/^https?:\/\//i.test(url)) shell.openExternal(url); }
function notify(c, body) {
  if (!win || c.parent || win.isFocused() || !Notification.isSupported()) return;
  const n = new Notification({ title: c.title, body: `${NAMES[c.provider]}: ${body}` }); n.on('click', () => { win.show(); win.focus(); win.webContents.send('event', { type: 'open', id: c.id }); }); n.show(); return n;
}
const folder = () => prefer(path.join(app.getPath('documents'), 'Uniroof'), path.join(app.getPath('documents'), 'Switchboard')); const mode = pid => ({ mode: pid && hub.project(pid).mode || hub.store.data.settings.mode || 'ask' });
// Every agent the user could pick gets a provider; none starts a program before a chat uses it.
function addAgent(a) {
  const seen = hub.store.data.settings.agentModels ||= {}; NAMES[a.id] = a.name; if (hub.providers[a.id]) { Object.assign(hub.providers[a.id].def, a); hub.providers[a.id].name = a.name; return; }
  hub.providers[a.id] = new Acp(hub, peer, { ...a, models: seen[a.id] || [] }, x => { seen[a.id] = x.models; hub.store.save(); hub.emit('event', { type: 'models', provider: a.id }); });
}
const agentList = () => agentKit.catalogue(hub.store.data.settings).map(a => ({ id: a.id, name: a.name, note: a.note, install: a.install, found: !!a.path, on: a.on, custom: !!a.custom, command: [a.cmd, ...a.args].join(' ') }));
const toldAgents = () => { hub.store.save(); const l = agentList(); hub.emit('event', { type: 'agents', list: l }); return l; };
const provider = p => { const x = hub.providers[p]; if (!x) throw new Error('Unknown AI: ' + p); return x; };

// On Windows Claude's own window asks this. Elsewhere its sign-in goes straight to the browser, so it has to be known first.
async function way(p) {
  if (WIN || p !== 'claude') return; const o = { type: 'question', message: 'How do you want to sign in to Claude?', detail: 'Anthropic’s sign-in page opens in your browser.', buttons: ['Claude Subscription', 'API Account', 'Cancel'], defaultId: 0, cancelId: 2 };
  const { response } = await dialog.showMessageBox(win, o); if (response === 2) throw new Error('Sign-in was cancelled.'); return response ? 'console' : 'claudeai';
}

const place = owner => hub.chats.find(c => c.id === owner)?.cwd || hub.project(owner).cwd; // panes belong to a chat or a project

const API = {
  commands: id => hub.commands(id), compact: id => hub.compact(id), branch: (id, item) => hub.branch(id, item), refreshUsage: p => provider(p).refreshUsage(),
  terms: o => hub.terminals.list(o), termOpen: (o, c, r) => hub.terminals.open(o, place(o), c, r), termReplay: id => hub.terminals.replay(id), termWrite: (id, d) => hub.terminals.write(id, d), termSize: (id, c, r) => hub.terminals.resize(id, c, r), termClose: id => hub.terminals.close(id),
  webState: o => hub.browser.state(o), webGo: (o, what, url) => { place(o); return hub.browser.go(o, what, url); }, webPlace: (o, b) => { const z = win.webContents.getZoomFactor(); hub.browser.place(o, b && { x: b.x * z, y: b.y * z, width: b.width * z, height: b.height * z }); }, webPicture: o => hub.browser.picture(o), webFile: (o, rel) => hub.browser.openFile(o, files.inside(place(o), rel)),
  dir: (o, rel) => files.dir(place(o), rel), readFile: (o, rel) => files.read(place(o), rel), findFile: (o, q) => files.find(place(o), q), changes: o => files.changes(place(o)), undoChange: (o, rel, state, hunk) => files.undo(place(o), rel, state, hunk, f => shell.trashItem(f)),
  openFile: async (o, rel) => { const f = fs.realpathSync.native(files.inside(place(o), rel)); if (!opens(f)) shell.showItemInFolder(f); else { const e = await shell.openPath(f); if (e) throw new Error(e); } }, showFile: (o, rel) => shell.showItemInFolder(files.inside(place(o), rel)),
  // A link or film in an answer. The words come from an AI, so the real name decides: a link that leads out of the folder, or a program written as "x.exe.", does not get through.
  openLink: async (o, p, show) => { files.inside(place(o), p); const root = fs.realpathSync.native(place(o)); let f; try { f = fs.realpathSync.native(path.resolve(place(o), p)); } catch { throw new Error(`It is not there: ${p}`); } files.inside(root, f); const rel = path.relative(root, f) || '.'; if (WIN && rel.includes(':')) throw new Error('That is not a file or folder.'); return show ? API.showFile(o, rel) : API.openFile(o, rel); },
  computers: () => hub.computers.state(), computersLook: () => hub.computers.refresh(), computersGoOn: on => hub.computers.goOn(!!on), computersAround: () => hub.computers.around(), computerPair: (to, code) => hub.computers.pair(to, code), computerSet: (id, p) => hub.computers.set(id, p), computerRemove: id => { far.closeAll(id); hub.team.forget(id); return hub.computers.remove(id); }, openChats: (id, chat) => far.chats(id, chat),
  team: () => hub.team.state(), teamAdd: (id, o) => hub.team.add(id, o), teamUse: (id, computer, text) => hub.team.use(id, computer, text), teamDrop: (id, computer) => hub.team.drop(id, computer), teamProjects: computer => hub.team.projects(computer), openScreen: id => far.screen(id), computerStop: (id, job) => hub.computers.stop(id, job),
  hostSet: on => hub.computers.setHost(on), hostCode: () => hub.computers.code(), hostRemove: id => hub.computers.host?.remove(id), hostStop: () => { hub.computers.host?.halt(); }, hostLevel: (id, l) => hub.computers.host?.set(id, l), hostApprove: (id, on) => hub.computers.host?.approve(id, on === true), hostResume: id => hub.computers.host?.resume(id), hostAnswer: (job, yes, always) => hub.computers.allow(job, yes, always, from),
  agents: () => agentList(),
  setAgent: (id, on) => { const s = hub.store.data.settings.agents; s.on = s.on.filter(x => x !== id); if (on) { if (!agentList().some(a => a.id === id)) throw new Error('Unknown agent.'); s.on.push(id); } return toldAgents(); },
  addAgent: (name, command) => {
    name = String(name || '').trim().slice(0, 30); command = String(command || '').trim(); if (!name || !command) throw new Error('Give the agent a name and the command that starts it in ACP mode.');
    const s = hub.store.data.settings.agents; const id = 'x-' + uid().slice(0, 6); if (!agentKit.locate(agentKit.split(command)[0])) throw new Error(`No program called ${agentKit.split(command)[0]} was found on this computer.`);
    s.custom.push({ id, name, command }); s.on.push(id); addAgent(agentKit.catalogue(hub.store.data.settings).find(a => a.id === id)); return toldAgents();
  },
  removeAgent: async id => {
    const s = hub.store.data.settings.agents; if (!s.custom.some(c => c.id === id)) throw new Error('Only an agent you added yourself can be removed. Turn the others off instead.');
    if (hub.chats.some(c => c.provider === id && hub.state(c.id).busy)) throw new Error('A chat is still working with this agent. Stop it first.');
    hub.providers[id]?.closeAll(); s.custom = s.custom.filter(c => c.id !== id); s.on = s.on.filter(x => x !== id); return toldAgents();
  },
  init: () => ({ window: state(win), agents: agentList(), chats: hub.list(), projects: hub.projects, groups: hub.groups, settings: hub.store.data.settings, home: folder(), crash: hub.crash.view(), update: updates.view() }), crashGo: yes => hub.crash.go(!!yes),
  setting: (k, v) => { hub.store.data.settings[k] = v; hub.store.save(); if (k === 'theme') nativeTheme.themeSource = v; },
  items: id => { hub.chat(id); return hub.items(id); },
  create: o => { // from: a chat this one starts out of, so it works in the same place
    const f = o.from && hub.chat(o.from); const c = hub.create({ ...mode(f ? f.projectId : o.projectId), ai: o.ai, projectId: f ? f.projectId : o.projectId, cwd: f ? f.cwd : o.projectId ? hub.project(o.projectId).cwd : o.cwd || folder() });
    if (f) { Object.assign(c, { groupId: f.groupId, dirs: f.dirs, copyOf: f.copyOf, branch: f.branch }); hub.changed(c); } return hub.view(c);
  },
  window: what => act(win, what), quit: () => { sure = true; win.close(); }, createGroup: name => hub.createGroup(name), updateGroup: (id, p) => hub.updateGroup(id, p), removeGroup: id => hub.removeGroup(id),
  separate: async id => {
    const c = hub.chat(id); if (c.session || c.busy || hub.items(id).length) throw new Error('Only a chat that has not started yet can move to its own copy.');
    const r = await files.separate(c.cwd, path.join(DATA, 'worktrees'), c.id); hub.terminals.closeOwner(id); c.copyOf = c.cwd; c.cwd = r.cwd; c.branch = r.branch; hub.changed(c);
    const { setup } = commandsFor(await copies.root(c.copyOf));
    if (setup) { hub.put(id, { kind: 'note', text: `Setting up the copy: ${setup}. Messages wait until it is ready.` }); hold(id, copies.run(setup, c.cwd, { UNIROOF_SOURCE: c.copyOf, UNIROOF_COPY: c.cwd }).then(r => { if (hub.chats.includes(c)) hub.put(id, { kind: 'note', text: r.ok ? 'The copy is ready.' : 'The setup command failed. The copy is there, but may be incomplete. ' + r.out.slice(-600) }); })); }
    return hub.view(c);
  },
  copyCommands: async cwd => { const root = await copies.root(cwd).catch(() => { throw new Error('This folder is not a git project.'); }); return { root, ...commandsFor(root) }; },
  setCopyCommands: (root, o) => { const s = hub.store.data.settings; s.copies = { ...s.copies, [fold(root)]: { setup: o.setup || '', cleanup: o.cleanup || '' } }; hub.store.save(); },
  copyState: id => { const c = hub.chat(id); if (!c.copyOf) throw new Error('This chat has no separate copy.'); return copies.state(c, path.join(DATA, 'worktrees')); },
  // Takes the copy and its branch away; every chat that worked in it goes on in the original folder.
  removeCopy: async (id, seen) => {
    const c = hub.chat(id); if (!c.copyOf) throw new Error('This chat has no separate copy.'); const base = path.join(DATA, 'worktrees'); const was = c.cwd;
    const all = hub.chats.filter(x => x.cwd === was); if (all.some(x => hub.state(x.id).busy || hub.ready.has(x.id))) throw new Error('A chat is still working in this copy. Stop it first.');
    const work = (async () => {
      for (const x of all) { hub.terminals.closeOwner(x.id); if (x.provider) await hub.providers[x.provider].close?.(x, true); } // true: the AI's program lets go of the folder too
      const s = await copies.remove(c, base, seen, commandsFor(await copies.root(c.copyOf)).cleanup); const back = c.copyOf, branch = c.branch;
      for (const x of all) {
        Object.assign(x, { cwd: back, copyOf: null, branch: null, session: null, forkFrom: null, parked: {}, carry: !!hub.items(x.id).length }); // a session belongs to its folder, so the next turn starts a new one that reads the conversation
        hub.put(x.id, { kind: 'note', text: `The separate copy and its branch ${branch} were removed. This chat now works in ${back}.${s.ahead ? ` The branch ended at commit ${s.tip.slice(0, 10)}.` : ''}` }); hub.changed(x);
      }
    })();
    for (const x of all) hold(x.id, work); await work; return hub.view(c);
  },
  again: id => hub.again(id), sync: id => hub.sync(id),
  createProject: o => hub.createProject({ name: o.name, cwd: o.cwd || folder() }), updateProject: (id, p) => hub.updateProject(id, p), addBrief: async id => { const p = hub.project(id); await brief.add(p.cwd, p.name); hub.updateProject(id, { brief: true }); ticks(p); return brief.state(p.cwd); }, brief: id => { const p = hub.project(id); return p.brief ? brief.state(p.cwd) : null; }, removeProject: id => hub.removeProject(id), setManager: (id, on) => hub.setManager(id, on, mode()),
  board: async id => { const p = hub.project(id); if (!p.brief) return null; ticks(p); return brief.board(p.cwd, p.ticks); },
  boardEdit: (id, e) => { const p = hub.project(id); if (!p.brief) throw new Error('This project has no brief.'); brief.edit(p.cwd, e); ticks(p); hub.saveProject(p); },
  setPeerOpen: (id, hours) => { const p = hub.setPeerOpen(id, hours); hub.team.limit(id); return p; }, // the same: only the user, by hand, here
  // What a project used (spend.cjs). Only the window has these.
  spend: (id, days, now) => { hub.team.spend(id, { now: !!now }); const l = hub.team.state()[id] || []; return hub.spend.view(id, days, hub.team.places(id).map(x => ({ id: x.id, name: hub.team.name(x.id), online: !!l.find(y => y.id === x.id)?.online }))); },
  spendEarlier: id => { hub.spend.earlier(id); return hub.team.spend(id, { now: true, earlier: true }); }, spendStop: id => hub.spend.stop(id), setKinds: (id, l) => { hub.spend.setKinds(id, l); hub.team.spend(id, { now: true }); }, setKind: (id, k) => hub.spend.setKind(id, k), pricePage: w => { const l = require('./prices.cjs').PAGES; if (Object.hasOwn(l, w)) external(l[w]); },
  setPeerMax: (id, n) => { const p = hub.setPeerMax(id, n); hub.team.limit(id); return p; }, // only from the window here: no chat and no other computer has this
  setBlocks: (id, list) => { hub.setBlocks(id, list); return hub.project(id).blocks; }, blockBack: (id, item) => hub.keeper.back(id, item, f => shell.trashItem(f)), blockKeep: (id, item) => hub.keeper.keep(id, item),
  boardShare: async (id, on) => { const p = hub.project(id); await brief.keepOut(p.cwd, !on); return brief.shared(p.cwd); },
  // A cheap model reads the project once and writes its map; every later chat saves that search.
  boardDraft: async id => {
    const p = hub.project(id); await brief.add(p.cwd, p.name); const b = await brief.board(p.cwd, p.ticks); const again = !!b.hub?.map.length;
    const c = hub.create({ ...mode(id), title: again ? 'Update the hub' : 'Write the hub', projectId: id, cwd: p.cwd }); hub.sendUser(c.id, brief.draft(b.dir, again), [], { label: { kind: 'coding', level: 2, title: '' } }); return hub.view(c);
  },
  feed: id => hub.feed(id), sendProject: (id, text, files, to) => hub.sendProject(id, text, files, to, mode()), stopProject: id => hub.stopProject(id),
  update: (id, patch) => hub.update(id, patch), remove: id => hub.remove(id), send: (id, text, files) => hub.sendUser(id, text, files), stop: id => hub.stop(id),
  settle: (id, ask, answer, who) => hub.settle(id, ask, answer, from || who),
  status: p => provider(p).status(), models: p => provider(p).models(),
  accounts: p => provider(p).list(), account: (p, id) => provider(p).look(id), useAccount: (p, id, all) => provider(p).use(id, all), goOn: ids => hub.goOn(ids), nameAccount: (p, id, name) => provider(p).rename(id, name), removeAccount: (p, id) => provider(p).remove(id), addAccount: async p => provider(p).add(external, await way(p)), cancelSignIn: p => provider(p).cancelSignIn(),
  signIn: async (p, id) => provider(p).signIn(id || provider(p).active, external, await way(p)),
  updateLook: () => updates.check(), updateGet: () => { updates.get(); }, updateGo: now => { updates.restart(!!now); }, updateStop: () => updates.cancel(), updateSeen: () => updates.seen(), updatePage: () => external(updates.page), updates: on => { API.setting('updates', !!on); if (on) return updates.check(); if (['available', 'ready'].includes(updates.view().state)) updates.set({ state: 'none' }); return updates.view(); },
  getClaude: async () => { await program.fetch(mb => hub.emit('event', { type: 'fetching', mb })); hub.router.signedIn = {}; },
  history: () => hub.handover.history(), bringIn: (h, link, projectId) => hub.handover.bringIn(h, link, projectId),
  readHistory: h => provider(h.provider).readHistory(h, true), search: (q, where) => search(hub, index, q, where),
  // A new chat from an earlier Claude Code or Codex chat, with everything up to and including one reply. The original stays as it is.
  branchEarlier: async (h, at, text) => {
    const all = await provider(h.provider).readHistory(h); if (!all[at] || all[at].text !== text) throw new Error('That reply is no longer in the chat. Open it again and retry.');
    const title = h.title.replace(/\s+/g, ' ').slice(0, 60); const c = hub.create({ ...mode(), ai: h.provider, title: title + ' (branch)', cwd: h.cwd,
      items: [...all.slice(0, at + 1).map(i => ({ ...i, old: true })), { kind: 'note', old: true, text: `Branched from "${title}" in ${NAMES[h.provider]}. The original is unchanged.` }] });
    c.carry = true; hub.changed(c); return hub.view(c);
  },
  pickFolder: async at => (await dialog.showOpenDialog(win, { ...(typeof at === 'string' ? { defaultPath: at } : {}), properties: ['openDirectory', 'createDirectory'] })).filePaths[0] || null,
  pickFiles: async at => (await dialog.showOpenDialog(win, { ...(typeof at === 'string' ? { defaultPath: at } : {}), properties: ['openFile', 'multiSelections'] })).filePaths.map(p => ({ path: p, name: path.basename(p) })),
  saveImage: (type, bytes) => { const ext = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp' }[type]; if (!ext) throw new Error('That kind of image is not supported.'); const d = path.join(DATA, 'attachments'); fs.mkdirSync(d, { recursive: true }); const p = path.join(d, uid() + ext); fs.writeFileSync(p, Buffer.from(bytes)); return { path: p, name: 'Pasted image' + ext }; },
  openFolder: cwd => fs.existsSync(cwd) ? opens(cwd) ? shell.openPath(cwd) : shell.showItemInFolder(cwd) : Promise.reject(new Error('That folder does not exist yet.')),
};
ipcMain.handle('api', async (e, name, args) => {
  const run = callers.get(e.sender.id); if (!run || e.senderFrame !== e.sender.mainFrame) return { error: 'Not allowed.' };
  const { id } = e.sender, l = touched.get(id); let work; from = { via: 'window', window: id, input: l ? `${l.what}, ${Date.now() - l.at} ms before` : 'none' };
  try { try { work = run(name, args); } finally { from = null; } return { value: await work }; } catch (err) { return { error: err.message || String(err), code: err.code }; }
});
