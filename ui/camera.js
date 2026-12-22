'use strict';
// Films one screen and hands on pictures: at most two that the other side has not shown yet, always the newest, and a sharper one when the screen rests.
let film = 0, newest = null, waiting = 0, busy = false, rest = null, fit = 1; const board = new OffscreenCanvas(16, 16); const pen = board.getContext('2d', { alpha: false, desynchronized: true });
async function picture(quality) { const b = await board.convertToBlob({ type: 'image/jpeg', quality }); waiting++; camera.tell({ picture: await b.arrayBuffer() }); }
async function pump() {
  if (busy || !newest || waiting > 1) return; busy = true; clearTimeout(rest);
  try { const f = newest; newest = null; const w = Math.round(f.displayWidth * fit), h = Math.round(f.displayHeight * fit); if (board.width !== w || board.height !== h) { board.width = w; board.height = h; } pen.drawImage(f, 0, 0, w, h); f.close(); await picture(.62); } catch (e) { camera.tell({ error: e.message }); }
  busy = false; if (newest) pump(); else rest = setTimeout(async () => { if (busy || newest) return; busy = true; await picture(.9).catch(() => {}); busy = false; pump(); }, 450);
}
async function start({ film: id, width, height }) {
  const mine = ++film; fit = Math.min(1, 2560 / width, 1440 / height); waiting = 0;
  const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: id, maxWidth: width, maxHeight: height, maxFrameRate: 24 } } }); const [track] = s.getVideoTracks(); const read = new MediaStreamTrackProcessor({ track }).readable.getReader();
  for (;;) { const { done, value } = await read.read(); if (done || mine !== film) { value?.close(); track.stop(); if (done && mine === film) camera.tell({ error: 'It ended.' }); return; } newest?.close(); newest = value; pump(); }
}
camera.on(m => { if (m.ack) { waiting = Math.max(0, waiting - 1); pump(); } else start(m).catch(e => camera.tell({ error: e.message })); });
