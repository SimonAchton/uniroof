'use strict';
// The oldest GPT version a project's chats may get by themselves. It stands in the project's brief, so it goes along to the paired computers that work on it:
//   project-brief/MODELS.json   { "gptFrom": "6.3" }
// Without the file nothing changes. It is read for each message, so a change counts at once. A model the user has chosen for a chat stays.
const fs = require('node:fs'); const path = require('node:path'); const { DIR } = require('./brief.cjs');
const version = s => { const m = /^(?:gpt-)?(\d+)(?:\.(\d+))?/.exec(String(s)); return m && [Number(m[1]), Number(m[2] || 0)]; };
const newer = (a, b) => a[0] - b[0] || a[1] - b[1];
const fits = (id, from) => { if (!from) return true; const v = version(id); return !!v && newer(v, version(from)) >= 0; };
function gptFrom(cwd) { // '6.3' or null. A file that is there but says nothing clear is an error: never quietly without the limit
  let t; try { t = fs.readFileSync(path.join(cwd, DIR, 'MODELS.json'), 'utf8'); } catch (e) { if (['ENOENT', 'ENOTDIR'].includes(e.code)) return null; throw new Error(`${DIR}/MODELS.json could not be read (${e.code}), so no GPT model was chosen.`); }
  let v; try { v = JSON.parse(t.replace(/^\uFEFF/, '')).gptFrom; } catch { /* said below */ } if (!/^\d+(\.\d+)?$/.test(String(v))) throw new Error(`${DIR}/MODELS.json has to look like { "gptFrom": "6.3" }, so no GPT model was chosen.`); return String(v);
}
// The newest model of a family. With a limit: of that family from there on, else Sol, else Astra.
function newest(all, family, from) {
  const of = f => all.filter(m => m.id.endsWith('-' + f) && fits(m.id, from)).sort((a, b) => newer(version(b.id) || [0, 0], version(a.id) || [0, 0]))[0];
  return of(family) || (from ? of('sol') || of('astra') : undefined);
}
const none = from => new Error(`There is no GPT model from version ${from} on to choose now, and this project takes no older one (project-brief/MODELS.json).`);
module.exports = { gptFrom, fits, newest, none };
