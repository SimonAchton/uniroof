'use strict';
// The window's own shape. On macOS and Linux it is an ordinary window. On Windows the page draws the rounded outline in a see-through window; this gives that window back what Windows otherwise
// leaves out for see-through ones: the sizing frame that snapping, Win+arrow keys and snap layouts need, without the square frame it would draw.
const GWL_STYLE = -16, WS_THICKFRAME = 0x40000, FRAME_CHANGED = 0x37; // 0x37: keep size, place, order and focus; only the frame changed
const NC_RENDERING = 2, CORNERS = 33, BORDER = 34;
let api; // null when Windows cannot be asked: the window is still rounded, but snaps only by its own menu
function load() {
  if (api !== undefined) return api;
  try {
    const koffi = require('koffi'); const u = koffi.load('user32.dll'), d = koffi.load('dwmapi.dll');
    api = { get: u.func('int __stdcall GetWindowLongW(intptr_t h, int i)'), set: u.func('int __stdcall SetWindowLongW(intptr_t h, int i, int v)'), pos: u.func('bool __stdcall SetWindowPos(intptr_t h, intptr_t after, int x, int y, int w, int t, uint f)'), attr: d.func('int __stdcall DwmSetWindowAttribute(intptr_t h, uint k, int *v, uint n)') };
  } catch { api = null; }
  return api;
}
const handle = win => win.getNativeWindowHandle().readBigInt64LE(0);
function frame(win) {
  if (process.platform !== 'win32' || win.isDestroyed() || !load()) return; const h = handle(win); const s = api.get(h, GWL_STYLE); if (s & WS_THICKFRAME) return;
  for (const [k, v] of [[NC_RENDERING, 1], [CORNERS, 1], [BORDER, -2]]) api.attr(h, k, [v], 4);
  api.set(h, GWL_STYLE, s | WS_THICKFRAME); api.pos(h, 0, 0, 0, 0, 0, FRAME_CHANGED);
}
// Square corners when the window fills the screen or half of it, as Windows does with every window.
// On macOS the system rounds the window, and on Linux it is square, so there the page always fills it.
const state = win => { const full = win.isFullScreen(); const max = win.isMaximized() || full; return { max, full, flush: process.platform !== 'win32' || max || !!win.isSnapped?.() }; };
function shape(win, tell) {
  let was = ''; const look = () => { if (win.isDestroyed()) return; frame(win); const s = state(win); const k = JSON.stringify(s); if (k !== was) { was = k; tell(s); } };
  frame(win); for (const e of ['resize', 'move', 'maximize', 'unmaximize', 'restore', 'show', 'enter-full-screen', 'leave-full-screen']) win.on(e, look);
}
const act = (win, what) => ({ min: () => win.minimize(), max: () => win.isFullScreen() ? win.setFullScreen(false) : win.isMaximized() ? win.unmaximize() : win.maximize(), close: () => win.close() }[what]?.());
module.exports = { shape, state, act, handle, load };
