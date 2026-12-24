'use strict';
// This computer's screen, shown live to another of the user's computers, and the small sign that says so. A hidden window films the screen; its pictures go out as JPEG.
const { BrowserWindow, desktopCapturer, screen, session, ipcMain, systemPreferences } = require('electron'); const path = require('node:path'); const os = require('node:os'); const { Hands } = require('./input.cjs'); const { MacHands } = require('./computer.cjs'); const { WIN, MAC } = require('./platform.cjs'); const clips = require('./clip.cjs');
const cameras = new Map(); ipcMain.on('camera', (e, m) => cameras.get(e.sender.id)?.(m)); const UI = path.join(__dirname, '..', 'ui');
const real = d => WIN ? screen.dipToScreenRect(null, d.bounds) : { x: d.bounds.x * d.scaleFactor, y: d.bounds.y * d.scaleFactor, width: Math.round(d.bounds.width * d.scaleFactor), height: Math.round(d.bounds.height * d.scaleFactor) }; // in pixels
const NOFILM = 'That Mac does not let Uniroof show its screen yet. On the Mac: System Settings, Privacy & Security, Screen & System Audio Recording, turn on Uniroof, then start Uniroof there again.';

async function share({ pipe, may }) {
  const s = session.fromPartition('camera'); s.setPermissionRequestHandler((w, p, cb) => cb((p === 'display-capture' || p === 'media') && cameras.has(w.id))); s.setPermissionCheckHandler((w, p) => (p === 'display-capture' || p === 'media') && !!w && cameras.has(w.id));
  const list = screen.getAllDisplays(); const main = screen.getPrimaryDisplay().id; list.sort((a, b) => (b.id === main) - (a.id === main) || a.bounds.x - b.bounds.x); let on = list[0]; let sent = 0; const control = may.screen === 'use' && (WIN || MAC);
  const w = new BrowserWindow({ show: false, width: 200, height: 200, webPreferences: { session: s, preload: path.join(__dirname, 'camera.cjs'), sandbox: true, contextIsolation: true, backgroundThrottling: false } }); const id = w.webContents.id;
  const shown = () => screen.getAllDisplays().find(d => d.id === on.id) || on; if (control && MAC) systemPreferences.isTrustedAccessibilityClient(true); // macOS asks the person there, once
  const hands = !control ? null : MAC ? new MacHands(text => pipe.say({ note: text }), () => shown().bounds) : new Hands(() => real(shown())); const letGo = () => hands?.do({ release: true }); const clip = control && new clips.Clip({ board: clips.board(), say: m => pipe.say(m), note: text => pipe.say({ note: text }) }); const end = () => { cameras.delete(id); if (clip) clip.set(false); if (hands?.stop) hands.stop(); else letGo(); if (!w.isDestroyed()) w.destroy(); };
  cameras.set(id, m => { if (m.error) { pipe.say({ error: 'The screen could not be filmed. The computer may be locked. ' + m.error }); return; } if (m.picture) { sent++; pipe.bytes(Buffer.from(m.picture)); } });
  pipe.on('close', end); w.webContents.on('render-process-gone', () => pipe.close());
  // Asking for the list of screens is also what makes macOS ask the person there.
  const film = async () => { const src = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } }).catch(e => { if (MAC) return []; throw e; }); if (MAC && systemPreferences.getMediaAccessStatus('screen') !== 'granted') throw new Error(NOFILM); const one = src.find(x => x.display_id === String(on.id)) || src[list.indexOf(on)] || src[0]; if (!one) throw new Error('No screen was found there.'); const r = real(on); if (!w.isDestroyed()) w.webContents.send('camera', { film: one.id, width: r.width, height: r.height }); };
  pipe.on('message', m => {
    if (m.ack) { if (!w.isDestroyed()) w.webContents.send('camera', { ack: 1 }); }
    else if ('clipboard' in m) { if (clip) clip.set(m.clipboard); } else if (m.clip) { if (clip) clip.take(m.clip); }
    else if ('screen' in m) { const d = list.find(d => d.id === m.screen); if (d) { letGo(); on = d; film().catch(e => pipe.say({ error: e.message })); } }
    else try { hands?.do(m); } catch (e) { pipe.say({ note: 'Mouse and keys do not work there: ' + e.message }); }
  });
  try { await w.loadFile(path.join(UI, 'camera.html')); } catch (e) { if (pipe.open) throw e; return; } if (!pipe.open) return end();
  pipe.say({ hello: { name: os.hostname().replace(/\.local$/, ''), control, clip: !!clip, on: on.id, screens: list.map((d, i) => ({ id: d.id, name: list.length > 1 ? `Screen ${i + 1}` : 'Screen', width: real(d).width, height: real(d).height })) } }); await film();
}

// Stays on top while somebody sees the screen; it is left out of the pictures.
class Sign {
  constructor(handle) { this.handle = handle; }
  set(l) { // l: [{ name, control }]
    const k = JSON.stringify(l); if (k === this.was) return; this.was = k; if (!l.length) { this.w?.destroy(); this.w = null; return; }
    const text = l.length > 1 ? `${l.length} computers use this screen` : `${l[0].name} ${l[0].control ? 'controls this computer' : 'sees this screen'}`; if (this.w && !this.w.isDestroyed()) return this.w.webContents.send('event', { type: 'sign', text });
    const { workArea: a } = screen.getPrimaryDisplay(); const W = 420, H = 64; const w = this.w = new BrowserWindow({ x: Math.round(a.x + (a.width - W) / 2), y: a.y + 6, width: W, height: H, frame: false, transparent: true, resizable: false, minimizable: false, maximizable: false, skipTaskbar: true, focusable: false, show: false, alwaysOnTop: true, hasShadow: false, title: 'Uniroof', webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true } });
    w.setAlwaysOnTop(true, 'screen-saver'); w.setContentProtection(true); if (MAC) w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true }); this.handle(w); w.loadFile(path.join(UI, 'sign.html')).then(() => { if (w.isDestroyed()) return; w.webContents.send('event', { type: 'sign', text }); w.showInactive(); }).catch(() => {});
  }
}
module.exports = { share, Sign };
