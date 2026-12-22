'use strict';
// Mouse and keys from another of the user's computers, given to Windows. Only used after the user chose "See and control" for that computer.
const MOVE = 1, DOWN = { 0: 2, 2: 8, 1: 0x20 }, UP = { 0: 4, 2: 0x10, 1: 0x40 }, WHEEL = 0x800, HWHEEL = 0x1000, ABSOLUTE = 0x8000, WHOLE = 0x4000; const EXTENDED = 1, KEYUP = 2, UNICODE = 4, SCAN = 8;
// Windows scan codes by the place of a key on the keyboard; 0xe000 marks the second set.
const SCANS = { Escape: 1, Minus: 12, Equal: 13, Backspace: 14, Tab: 15, BracketLeft: 26, BracketRight: 27, Enter: 28, ControlLeft: 29, Semicolon: 39, Quote: 40, Backquote: 41, ShiftLeft: 42, Backslash: 43, Comma: 51, Period: 52, Slash: 53, ShiftRight: 54, NumpadMultiply: 55, AltLeft: 56, Space: 57, CapsLock: 58, NumLock: 0xe045, ScrollLock: 70, Numpad7: 71, Numpad8: 72, Numpad9: 73, NumpadSubtract: 74, Numpad4: 75, Numpad5: 76, Numpad6: 77, NumpadAdd: 78, Numpad1: 79, Numpad2: 80, Numpad3: 81, Numpad0: 82, NumpadDecimal: 83, IntlBackslash: 86, F11: 87, F12: 88, NumpadEnter: 0xe01c, ControlRight: 0xe01d, NumpadDivide: 0xe035, PrintScreen: 0xe037, AltRight: 0xe038, Home: 0xe047, ArrowUp: 0xe048, PageUp: 0xe049, ArrowLeft: 0xe04b, ArrowRight: 0xe04d, End: 0xe04f, ArrowDown: 0xe050, PageDown: 0xe051, Insert: 0xe052, Delete: 0xe053, MetaLeft: 0xe05b, MetaRight: 0xe05c, ContextMenu: 0xe05d };
[...'1234567890'].forEach((k, i) => { SCANS['Digit' + k] = 2 + i; }); [...'QWERTYUIOP'].forEach((k, i) => { SCANS['Key' + k] = 16 + i; }); [...'ASDFGHJKL'].forEach((k, i) => { SCANS['Key' + k] = 30 + i; }); [...'ZXCVBNM'].forEach((k, i) => { SCANS['Key' + k] = 44 + i; }); for (let i = 1; i <= 10; i++) SCANS['F' + i] = 58 + i;

const mouse = (flags, x = 0, y = 0, data = 0) => { const b = Buffer.alloc(40); b.writeInt32LE(x, 8); b.writeInt32LE(y, 12); b.writeInt32LE(data, 16); b.writeUInt32LE(flags, 20); return b; };
const key = (scan, flags) => { const b = Buffer.alloc(40); b.writeUInt32LE(1, 0); b.writeUInt16LE(scan, 10); b.writeUInt32LE(flags, 12); return b; };
let win; function windows() {
  if (win) return win; const koffi = require('koffi'); const u = koffi.load('user32.dll'); const send = u.func('uint32 __stdcall SendInput(uint32 n, const void *p, int size)');
  const [front, thread, layout, scan, map, metric] = ['intptr __stdcall GetForegroundWindow()', 'uint32 __stdcall GetWindowThreadProcessId(intptr h, void *p)', 'intptr __stdcall GetKeyboardLayout(uint32 t)', 'int16 __stdcall VkKeyScanExW(uint16 c, intptr l)', 'uint32 __stdcall MapVirtualKeyExW(uint32 c, uint32 t, intptr l)', 'int __stdcall GetSystemMetrics(int i)'].map(s => u.func(s));
  return win = {
    send: l => send(l.length, Buffer.concat(l), 40), // 0 when Windows refuses, for example while a window of an administrator is in front
    find: c => { const l = layout(thread(front(), null)); const r = scan(c.charCodeAt(0), l); return r === -1 ? null : { scan: map(r & 255, 0, l), shift: r >> 8 & 7 }; }, // which key gives this character on this computer's own layout
    whole: () => ({ x: metric(76), y: metric(77), width: metric(78), height: metric(79) }),
  };
}
class Hands {
  constructor(area, os = windows()) { Object.assign(this, { area, os }); this.keys = new Map(); this.buttons = new Set(); } // area: the shown screen, in real pixels
  place(m) { const w = this.os.whole(), a = this.area(); const c = v => Math.min(1, Math.max(0, Number(v) || 0)); const px = a.x + c(m.x) * (a.width - 1), py = a.y + c(m.y) * (a.height - 1); return mouse(MOVE | ABSOLUTE | WHOLE, Math.round((px - w.x) * 65535 / Math.max(1, w.width - 1)), Math.round((py - w.y) * 65535 / Math.max(1, w.height - 1))); }
  held(...l) { return l.some(c => this.keys.has(c)); }
  do(m) {
    if (m.release) return this.release(); const l = [];
    if (m.m === 'move') l.push(this.place(m));
    else if (m.m === 'down' && Object.hasOwn(DOWN, m.b)) { this.buttons.add(m.b); l.push(this.place(m), mouse(DOWN[m.b])); }
    else if (m.m === 'up' && this.buttons.delete(m.b)) l.push(this.place(m), mouse(UP[m.b]));
    else if (m.m === 'wheel') { const n = v => Math.max(-2400, Math.min(2400, Math.round(-(Number(v) || 0) * 1.2))); if (n(m.dy)) l.push(mouse(WHEEL, 0, 0, n(m.dy))); if (n(m.dx)) l.push(mouse(HWHEEL, 0, 0, -n(m.dx))); }
    else if (m.k === 'down') l.push(...this.press(String(m.key), String(m.code)));
    else if (m.k === 'up' && this.keys.has(m.code)) { l.push(...this.keys.get(m.code)); this.keys.delete(m.code); }
    if (l.length) this.os.send(l);
  }
  // A character is typed with the key that gives it on this computer, so that different layouts agree and games see a real key; when no such key fits, as the character itself.
  press(k, code) {
    if (this.keys.size > 40) this.release(); const real = s => { const f = SCAN | (s >> 8 ? EXTENDED : 0); return [key(s & 255, f), key(s & 255, f | KEYUP)]; }; let pair;
    if (k.length === 1 && k !== ' ') {
      const ctrl = this.held('ControlLeft', 'ControlRight'), alt = this.held('AltLeft'), gr = this.held('AltRight'), shift = this.held('ShiftLeft', 'ShiftRight'); const f = this.os.find(k);
      if (ctrl && !gr || alt || this.held('MetaLeft', 'MetaRight')) pair = f?.scan ? real(f.scan) : null; else if (f?.scan && f.shift === (gr ? 6 : 0) + (shift ? 1 : 0)) pair = real(f.scan); else pair = [key(k.charCodeAt(0), UNICODE), key(k.charCodeAt(0), UNICODE | KEYUP)];
    }
    pair ||= Object.hasOwn(SCANS, code) ? real(SCANS[code]) : null; if (!pair) return []; this.keys.set(code, [pair[1]]); return [pair[0]];
  }
  release() { const l = [...[...this.keys.values()].flat(), ...[...this.buttons].map(b => mouse(UP[b]))]; this.keys.clear(); this.buttons.clear(); if (l.length) this.os.send(l); }
}
module.exports = { Hands, SCANS };
