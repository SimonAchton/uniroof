'use strict';
// What the words of an AI may make this app load or open: films shown in a message, and files behind a link or in the Files pane.
const fs = require('node:fs'); const path = require('node:path');
const inside = (f, dir) => { const in_ = (a, b) => { const r = path.relative(a, b); return !r || !r.startsWith('..') && !path.isAbsolute(r); }; try { return in_(dir, f) && in_(fs.realpathSync.native(dir), fs.realpathSync.native(f)); } catch { return false; } }; // the names are compared first, so that a made-up network path is never looked up

const FILM = /\.(mp4|webm)$/i; const PIECE = 2e6; // a film comes in pieces, and the player asks for the next one when it needs it
// The real file of a film that a chat or project may show, or null: it lies in the folders of that chat, whatever its name says, and is a film there too. The window's word is not enough.
function film(hub, owner, p) {
  if (typeof p !== 'string' || !path.isAbsolute(p) || !FILM.test(p) || p.includes('\0') || process.platform === 'win32' && p.slice(2).includes(':')) return null; const c = hub.chats.find(c => c.id === owner), o = c || hub.projects.find(x => x.id === owner); if (!o) return null;
  const dirs = c ? [c.cwd, ...hub.dirs(c)] : [o.cwd, ...(o.dirs || []), ...hub.chats.filter(x => x.projectId === o.id).map(x => x.cwd)]; const at = path.resolve(p); if (!dirs.some(d => d && inside(at, d))) return null;
  try { const f = fs.realpathSync.native(at); return FILM.test(f) && fs.statSync(f).isFile() ? f : null; } catch { return null; }
}
// Answers the player of the window, which asks for uniroof-film://film/?o=<chat or project>&p=<path>.
async function show(hub, q) {
  const u = new URL(q.url); const f = film(hub, u.searchParams.get('o'), u.searchParams.get('p')); if (!f) return new Response(null, { status: 404 }); const h = await fs.promises.open(f).catch(() => null); if (!h) return new Response(null, { status: 404 });
  try {
    const { size } = await h.stat(); const [, a, z] = /^bytes=(\d+)-(\d*)$/.exec(q.headers.get('range')) || [0, 0, '']; const from = Number(a); const n = Math.min(PIECE, size - from, z ? z - from + 1 : PIECE); if (!(n > 0)) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
    const { buffer, bytesRead } = await h.read(Buffer.alloc(n), 0, n, from); return new Response(buffer.subarray(0, bytesRead), { status: 206, headers: { 'x-content-type-options': 'nosniff', 'content-type': 'video/' + FILM.exec(f)[1].toLowerCase(), 'accept-ranges': 'bytes', 'content-length': String(bytesRead), 'content-range': `bytes ${from}-${from + bytesRead - 1}/${size}` } });
  } finally { await h.close(); }
}

// Only these kinds are opened with their program, because they hold nothing that runs. Everything else is shown in its folder, also what is not known here.
const CALM = /\.(png|jpe?g|gif|webp|bmp|tiff?|heic|avif|ico|mp4|webm|mov|mkv|avi|m4v|mp3|wav|ogg|flac|m4a|aac|opus|txt|md|markdown|log|json|ya?ml|toml|ini|pdf)$/i;
// real: the name after every link was followed. A folder opens too, unless the system takes it for a program (Mac bundles, Windows folders named after a system part).
function opens(real) { let s; try { s = fs.statSync(real); } catch { return false; } return s.isDirectory() ? !(process.platform === 'win32' ? /\.\{[^\\/]*\}$/ : /\.[^.\\/ ]+$/).test(real.replace(/[\\/]+$/, '')) : s.isFile() && CALM.test(real) && (process.platform === 'win32' || !(s.mode & 0o111)); }
module.exports = { inside, film, show, opens, FILM, PIECE };
