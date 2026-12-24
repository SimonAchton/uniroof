'use strict';
// The screen of another computer, and with "Control" on also its mouse and keys.
const $ = id => document.getElementById(id); const view = $('view'); const pen = view.getContext('2d', { alpha: false }); let control = false, can = false, clips = false, clip = true, all = [], on, next = null, drawing = false; const tell = m => api.call('input', m).catch(() => {});
async function draw() { // always the newest picture; the other side sends the next when one was shown
  if (drawing) return; drawing = true; while (next) { const d = next; next = null; try { const b = await createImageBitmap(new Blob([d])); if (view.width !== b.width || view.height !== b.height) { view.width = b.width; view.height = b.height; } pen.drawImage(b, 0, 0); b.close(); view.classList.add('on'); } catch { /* the next one follows */ } } drawing = false;
}
function setControl(v) { control = can && v; $('control').ariaChecked = String(control); $('control').textContent = control ? 'Controlling' : 'Control'; view.classList.toggle('control', control); if (control) view.focus(); else tell({ release: true }); share(); }
function share() { $('clip').hidden = !control || !clips; $('clip').ariaChecked = String(clip); tell({ clipboard: control && clips && clip }); } // one clipboard for both computers, only while controlling
function screens() { $('screens').hidden = all.length < 2; $('screens').replaceChildren(...all.map(s => { const b = document.createElement('button'); b.role = 'radio'; b.ariaChecked = String(s.id === on); b.textContent = s.name; b.onclick = () => { on = s.id; tell({ screen: s.id }); screens(); view.focus(); }; return b; })); }
api.onEvent(e => {
  if (e.type === 'picture') { next = e.data; tell({ ack: 1 }); draw(); }
  else if (e.type === 'hello') { document.title = $('name').textContent = e.name; can = e.control; clips = e.clip; all = e.screens; on = e.on; $('control').hidden = !can; $('state').textContent = can ? '' : 'You can only look'; $('card').hidden = true; screens(); setControl(can); }
  else if (e.type === 'note') { $('state').textContent = e.text; $('state').title = e.text; }
  else if (e.type === 'lost') { setControl(false); $('head').textContent = e.refused ? 'Not allowed' : 'Connection lost'; $('why').textContent = e.text; $('card').hidden = false; }
});
const at = e => { const r = view.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; }; let move = null;
view.addEventListener('pointermove', e => { if (!control) return; if (!move) requestAnimationFrame(() => { const m = move; move = null; if (m && control) tell({ m: 'move', ...m }); }); move = at(e); });
view.addEventListener('pointerdown', e => { view.focus(); if (!control) return; e.preventDefault(); view.setPointerCapture(e.pointerId); }); // a drag may leave the picture
view.addEventListener('mousedown', e => { if (control) { e.preventDefault(); view.focus(); move = null; tell({ m: 'down', b: e.button, n: e.detail, ...at(e) }); } }); view.addEventListener('mouseup', e => { if (control) { move = null; tell({ m: 'up', b: e.button, n: e.detail, ...at(e) }); } });
view.addEventListener('contextmenu', e => e.preventDefault()); view.addEventListener('wheel', e => { if (!control) return; e.preventDefault(); const k = e.deltaMode === 1 ? 33 : 1; tell({ m: 'wheel', dx: e.deltaX * k, dy: e.deltaY * k }); }, { passive: false });
const keys = e => { if (e.code === 'F11') { e.preventDefault(); if (e.type === 'keydown' && !e.repeat) full(); return; } if (!control || document.activeElement !== view || e.isComposing) return; e.preventDefault(); e.stopPropagation(); tell({ k: e.type === 'keydown' ? 'down' : 'up', key: e.key, code: e.code }); };
addEventListener('keydown', keys, true); addEventListener('keyup', keys, true); addEventListener('blur', () => tell({ release: true }));
async function full() { if (document.fullscreenElement) return document.exitFullscreen(); await document.documentElement.requestFullscreen(); await navigator.keyboard?.lock?.().catch(() => {}); $('hint').hidden = false; setTimeout(() => { $('hint').hidden = true; }, 2600); view.focus(); }
$('full').onclick = full; $('clip').onclick = () => { clip = !clip; share(); view.focus(); }; $('control').onclick = () => setControl(!control); $('again').onclick = () => { $('why').textContent = 'Connecting…'; api.call('again').catch(() => {}); };
