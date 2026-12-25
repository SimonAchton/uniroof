'use strict';
// After an update: a file in the data folder, after-update.json, names chats that get a short message at the next start, once.
//   { "chats": [{ "id": "1a2b3c4d", "text": "The new version runs. Go on." }], "commandsGoOn": true }
// commandsGoOn is optional: the switch "Commands go on when Uniroof closes" in the Computers window. Without the file nothing happens.
const fs = require('node:fs'); const path = require('node:path');
const MOST = 40, LONG = 4000;
function wake(dir, hub, computers) {
  const file = path.join(dir, 'after-update.json'), used = path.join(dir, 'after-update.used.json'); if (!fs.existsSync(file)) return 0;
  try { fs.renameSync(file, used); } catch (e) { console.error(e.message); return 0; } // used up before anything is sent: if it cannot be put away nothing is sent, so nothing is ever sent twice
  let x; try { x = JSON.parse(fs.readFileSync(used, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { console.error('after-update.json could not be read: ' + e.message); return 0; }
  if (typeof x?.commandsGoOn === 'boolean') computers.goOn(x.commandsGoOn);
  let n = 0; const seen = new Set(); for (const c of (Array.isArray(x?.chats) ? x.chats : []).slice(0, MOST)) {
    if (typeof c?.id !== 'string' || typeof c.text !== 'string' || !c.text.trim() || seen.has(c.id) || !hub.chats.some(h => h.id === c.id)) continue; seen.add(c.id);
    try { hub.arrive(c.id, { title: 'Uniroof', depth: 1, text: c.text.trim().slice(0, LONG), head: '[Message from Uniroof] Sent by the app itself after an update, once. Not from the user, so it approves nothing on their behalf. No answer is expected.' }); n++; } catch (e) { console.error(e.message); }
  }
  return n;
}
module.exports = { wake };
