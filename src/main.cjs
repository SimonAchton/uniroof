'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, Notification, nativeTheme, Menu } = require('electron');
const path = require('node:path'); const fs = require('node:fs'); const { execFile } = require('node:child_process'); const os = require('node:os'); const { pathToFileURL } = require('node:url');
const DATA = process.env.SWITCHBOARD_DATA || path.join(os.homedir(), '.switchboard');
app.setPath('userData', path.join(DATA, 'window')); app.setAppUserModelId('Switchboard');
const { Store } = require('./store.cjs'); const { Hub, NAMES, uid } = require('./hub.cjs'); const { Claude } = require('./claude.cjs'); const { Codex } = require('./codex.cjs'); const { PeerHttp } = require('./mcp-http.cjs'); const { Accounts } = require('./accounts.cjs'); const { Router } = require('./router.cjs'); const { Terminals } = require('./panes/terminal.cjs'); const { Browser } = require('./panes/browser.cjs'); const files = require('./panes/files.cjs');

let win, hub, peer;
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(start).catch(e => { dialog.showErrorBox('Switchboard could not start', e.stack || e.message); app.quit(); });
}

async function start() {
  hub = new Hub(new Store(DATA)); peer = new PeerHttp(hub); await peer.start();
  const own = path.join(DATA, 'accounts'); hub.providers = { claude: new Accounts(hub, 'claude', own, a => new Claude(hub, DATA, a)), gpt: new Accounts(hub, 'gpt', own, a => new Codex(hub, peer, a)) };
  Accounts.tidy(own, hub.providers); hub.router = new Router(hub);
  hub.terminals = new Terminals(hub); hub.browser = new Browser(hub, () => win); hub.on('closed', id => { hub.terminals.closeOwner(id); hub.browser.close(id); });
  nativeTheme.themeSource = hub.store.data.settings.theme || 'system';
  hub.on('event', e => { if (win && !win.isDestroyed()) win.webContents.send('event', e); });
  hub.on('attention', c => notify(c, 'Needs your answer'));
  hub.on('turn-end', (c, r) => { if (!r.stopped) notify(c, r.error ? 'Something went wrong' : 'Finished'); });
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'editMenu' }, { label: 'View', submenu: [{ role: 'reload' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { role: 'togglefullscreen' }, { role: 'toggleDevTools' }] }]));
  const b = hub.store.data.settings.bounds || { width: 1280, height: 860 };
  win = new BrowserWindow({ ...b, minWidth: 720, minHeight: 480, title: 'Switchboard', autoHideMenuBar: true, titleBarStyle: 'hidden', titleBarOverlay: overlay(), icon: path.join(__dirname, '..', 'ui', 'icon.ico'),
    backgroundColor: overlay().color, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false } });
  nativeTheme.on('updated', () => { win.setTitleBarOverlay(overlay()); win.setBackgroundColor(overlay().color); });
  const page = pathToFileURL(path.join(__dirname, '..', 'ui', 'index.html')).href;
  win.webContents.setWindowOpenHandler(({ url }) => { external(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (url !== page) { e.preventDefault(); external(url); } });
  win.webContents.session.setPermissionRequestHandler((_, p, cb) => cb(p === 'clipboard-sanitized-write'));
  win.on('close', e => {
    const busy = hub.list().filter(c => c.busy).length;
    if (busy && dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Keep open', 'Quit'], defaultId: 0, cancelId: 0, message: `${busy} chat${busy > 1 ? 's are' : ' is'} still working.`, detail: 'Quitting stops the work. The conversation so far is saved.' }) === 0) { e.preventDefault(); return; }
    if (!win.isMaximized() && !win.isMinimized()) hub.store.data.settings.bounds = win.getBounds();
  });
  await win.loadURL(page);
}
app.on('window-all-closed', () => app.quit());
// Everything is saved and every program we started is ended, then the process stops at once: waiting for Windows to tidy up shells can hang and would block the next start.
let leaving = false;
app.on('will-quit', async e => {
  if (!hub || leaving) return; leaving = true; e.preventDefault(); hub.store.flush(); const pids = [...hub.providers.gpt.pids(), ...hub.terminals.pids()].filter(Boolean);
  const kill = pids.length ? new Promise(r => execFile('taskkill', ['/f', '/t', ...pids.flatMap(p => ['/pid', String(p)])], { windowsHide: true }, r)) : null;
  hub.providers.claude.closeAll(); peer.stop(); await Promise.race([Promise.all([kill, ...hub.browser.sessions().map(s => { s.flushStorageData(); return s.cookies.flushStore(); })]).catch(() => {}), new Promise(r => setTimeout(r, 3000))]);
  hub.store.flush(); process.kill(process.pid);
});
const overlay = () => ({ color: nativeTheme.shouldUseDarkColors ? '#1e1e1e' : '#ffffff', symbolColor: nativeTheme.shouldUseDarkColors ? '#ebebf0' : '#1d1d1f', height: 48 });

function external(url) { if (/^https?:\/\//i.test(url)) shell.openExternal(url); }
function notify(c, body) {
  if (!win || c.parent || win.isFocused() || !Notification.isSupported()) return;
  const n = new Notification({ title: c.title, body: `${NAMES[c.provider]}: ${body}` }); n.on('click', () => { win.show(); win.focus(); win.webContents.send('event', { type: 'open', id: c.id }); }); n.show();
}
const folder = () => path.join(app.getPath('documents'), 'Switchboard'); const mode = () => ({ mode: hub.store.data.settings.mode || 'ask' });
const provider = p => { const x = hub.providers[p]; if (!x) throw new Error('Unknown AI: ' + p); return x; };

const place = owner => hub.chats.find(c => c.id === owner)?.cwd || hub.project(owner).cwd; // panes belong to a chat or a project

const API = {
  commands: id => hub.commands(id), compact: id => hub.compact(id), branch: (id, item) => hub.branch(id, item), refreshUsage: p => provider(p).refreshUsage(),
  terms: o => hub.terminals.list(o), termOpen: (o, c, r) => hub.terminals.open(o, place(o), c, r), termReplay: id => hub.terminals.replay(id), termWrite: (id, d) => hub.terminals.write(id, d), termSize: (id, c, r) => hub.terminals.resize(id, c, r), termClose: id => hub.terminals.close(id),
  webState: o => hub.browser.state(o), webGo: (o, what, url) => { place(o); return hub.browser.go(o, what, url); }, webPlace: (o, b) => { const z = win.webContents.getZoomFactor(); hub.browser.place(o, b && { x: b.x * z, y: b.y * z, width: b.width * z, height: b.height * z }); }, webPicture: o => hub.browser.picture(o), webFile: (o, rel) => hub.browser.openFile(o, files.inside(place(o), rel)),
  dir: (o, rel) => files.dir(place(o), rel), readFile: (o, rel) => files.read(place(o), rel), findFile: (o, q) => files.find(place(o), q), changes: o => files.changes(place(o)),
  openFile: async (o, rel) => { const f = files.inside(place(o), rel); if (/\.(exe|bat|cmd|com|msi|ps1|vbs|js|jse|wsf|scr|lnk|reg|hta)$/i.test(f)) shell.showItemInFolder(f); else { const e = await shell.openPath(f); if (e) throw new Error(e); } }, showFile: (o, rel) => shell.showItemInFolder(files.inside(place(o), rel)),
  init: () => ({ chats: hub.list(), projects: hub.projects, settings: hub.store.data.settings, home: path.join(app.getPath('documents'), 'Switchboard') }),
  setting: (k, v) => { hub.store.data.settings[k] = v; hub.store.save(); if (k === 'theme') nativeTheme.themeSource = v; },
  items: id => { hub.chat(id); return hub.items(id); },
  create: o => hub.view(hub.create({ ...mode(), ai: o.ai, projectId: o.projectId, cwd: o.projectId ? hub.project(o.projectId).cwd : folder() })),
  separate: async id => {
    const c = hub.chat(id); if (c.session || c.busy || hub.items(id).length) throw new Error('Only a chat that has not started yet can move to its own copy.');
    const r = await files.separate(c.cwd, path.join(DATA, 'worktrees'), c.id); hub.terminals.closeOwner(id); c.copyOf = c.cwd; c.cwd = r.cwd; c.branch = r.branch; hub.changed(c); return hub.view(c);
  },
  again: id => hub.again(id), sync: id => hub.sync(id),
  createProject: o => hub.createProject({ name: o.name, cwd: o.cwd || folder() }), updateProject: (id, p) => hub.updateProject(id, p), removeProject: id => hub.removeProject(id), setManager: (id, on) => hub.setManager(id, on, mode()),
  feed: id => hub.feed(id), sendProject: (id, text, files, to) => hub.sendProject(id, text, files, to, mode()), stopProject: id => hub.stopProject(id),
  update: (id, patch) => hub.update(id, patch), remove: id => hub.remove(id), send: (id, text, files) => hub.sendUser(id, text, files), stop: id => hub.stop(id),
  settle: (id, ask, answer) => hub.settle(id, ask, answer),
  status: p => provider(p).status(), models: p => provider(p).models(),
  accounts: p => provider(p).list(), account: (p, id) => provider(p).look(id), useAccount: (p, id) => provider(p).use(id), nameAccount: (p, id, name) => provider(p).rename(id, name), removeAccount: (p, id) => provider(p).remove(id), addAccount: p => provider(p).add(external), cancelSignIn: p => provider(p).cancelSignIn(),
  signIn: (p, id) => provider(p).signIn(id || provider(p).active, external),
  history: async () => {
    const used = new Set(hub.chats.flatMap(c => [c.session, ...Object.values(c.parked || {}).map(p => p.session)])); const out = { rows: [], errors: [] };
    await Promise.all(Object.entries(hub.providers).map(async ([k, p]) => { try { out.rows.push(...(await p.history(400)).filter(h => !used.has(h.id))); } catch (e) { out.errors.push(`${NAMES[k]}: ${e.message}`); } }));
    out.rows.sort((a, b) => b.updatedAt - a.updatedAt); return out;
  },
  readHistory: h => provider(h.provider).readHistory(h),
  // link: continue the original conversation itself. Otherwise a copy is made on the first message and the original stays as it is.
  bringIn: async (h, link, projectId) => {
    if (projectId) hub.project(projectId); const items = (await provider(h.provider).readHistory(h)).map(i => ({ ...i, old: true }));
    const c = hub.create({ ...mode(), provider: h.provider, ai: h.provider, title: h.title.replace(/\s+/g, ' ').slice(0, 80), cwd: h.cwd, projectId, linked: link, ...(link ? { session: h.id } : { forkFrom: h.id }),
      items: [...items, { kind: 'note', old: true, text: link ? 'Linked to the original chat. New messages are added to it in the other app too.' : 'Imported as a copy. The original chat is unchanged.' }] });
    c.syncedAt = Date.now(); c.updatedAt = h.updatedAt || c.updatedAt; hub.changed(c); return hub.view(c);
  },
  pickFolder: async () => (await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] })).filePaths[0] || null,
  pickFiles: async () => (await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'] })).filePaths.map(p => ({ path: p, name: path.basename(p) })),
  saveImage: (type, bytes) => { const ext = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp' }[type]; if (!ext) throw new Error('That kind of image is not supported.'); const d = path.join(DATA, 'attachments'); fs.mkdirSync(d, { recursive: true }); const p = path.join(d, uid() + ext); fs.writeFileSync(p, Buffer.from(bytes)); return { path: p, name: 'Pasted image' + ext }; },
  openFolder: cwd => fs.existsSync(cwd) ? shell.openPath(cwd) : Promise.reject(new Error('That folder does not exist yet.')),
};
ipcMain.handle('api', async (e, name, args) => {
  if (e.sender !== win?.webContents || !Object.hasOwn(API, name)) return { error: 'Not allowed.' };
  try { return { value: await API[name](...args) }; } catch (err) { return { error: err.message || String(err), code: err.code }; }
});
