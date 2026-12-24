'use strict';
// One clipboard for two computers while one controls the other: what is copied on either can be pasted on both.
// Nothing leaves the controlled computer that was copied before the control began, and nothing a password manager marks as private leaves either one.
const PRIVATE = ['ExcludeClipboardContentFromMonitorProcessing', 'Clipboard Viewer Ignore', 'org.nspasteboard.ConcealedType', 'org.nspasteboard.TransientType']; const MOST = 30e6;

class Clip {
  // board: { count, formats, has, text, html, png, write }; count: a number that changes with every copy, or null where the system has none; ms 0: looks only when told
  constructor({ board, say, note = () => {}, ms = 500 }) { Object.assign(this, { board, say, note, ms, on: false, last: null }); }
  mark() { const n = this.board.count(); if (n !== null) return `n${n}`; const v = this.read(); return v ? JSON.stringify(v) : this.board.formats().join(); }
  read() { // null: nothing that can be shared
    const b = this.board; if (PRIVATE.some(f => b.has(f))) return null; const f = b.formats(); const text = b.text(); const v = {};
    if (text) { v.text = text; if (f.includes('text/html')) v.html = b.html(); } else if (f.some(x => x.startsWith('image/'))) v.png = b.png(); return v.text || v.png ? v : null;
  }
  // from: 'now' shares only what is copied from now on; 'before' also what is there already.
  set(on, from = 'now') { on = !!on; if (on === this.on) return; this.on = on; clearInterval(this.timer); if (!on) return; if (from === 'now') this.last = this.mark(); if (this.ms) { this.timer = setInterval(() => this.look(), this.ms); this.timer.unref?.(); } if (from === 'before') this.look(); }
  look() {
    if (!this.on) return; try {
      const m = this.mark(); if (m === this.last) return; this.last = m; const v = this.read(); if (!v) return;
      if ((v.text?.length || 0) * 3 + (v.html?.length || 0) * 3 + (v.png?.length || 0) > MOST) { if (v.html && v.text.length * 3 <= MOST) delete v.html; else return this.note('What was copied is too large to be shared. Send it as a file instead.'); } this.say({ clip: v });
    } catch { /* another program holds the clipboard; the next look finds it */ this.last = null; }
  }
  take(v) { // copied on the other computer
    if (!this.on || !v || typeof v !== 'object') return; const s = k => typeof v[k] === 'string' && v[k] ? v[k] : undefined; const w = s('text') ? { text: s('text'), html: s('html') } : s('png') ? { png: s('png') } : null; if (!w) return;
    try { this.board.write(w); this.last = this.mark(); } catch { this.note('What was copied could not be put on the clipboard.'); } // not sent back
  }
}

let seen; const board = () => { // the real one
  if (seen) return seen; const { clipboard, nativeImage } = require('electron'); let number = null; if (process.platform === 'win32') try { number = require('koffi').load('user32.dll').func('uint32_t __stdcall GetClipboardSequenceNumber()'); } catch { /* compared by content instead */ }
  return seen = { count: () => number ? number() : null, formats: () => clipboard.availableFormats(), has: f => clipboard.has(f), text: () => clipboard.readText(), html: () => clipboard.readHTML(), png: () => { const i = clipboard.readImage(); return i.isEmpty() ? '' : i.toPNG().toString('base64'); },
    write: v => { if (v.png) { const i = nativeImage.createFromBuffer(Buffer.from(v.png, 'base64')); if (i.isEmpty()) throw new Error('no picture'); clipboard.writeImage(i); } else clipboard.write({ text: v.text, ...(v.html ? { html: v.html } : {}) }); } };
};
module.exports = { Clip, board };
