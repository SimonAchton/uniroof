'use strict';
// A project's brief: five short files in its folder. HUB.md says where things are and which rules hold, so that a chat finds its way without searching;
// the others hold the plan, the progress with milestones, the to-dos and what was decided. Chats read and keep them, and the project page shows and edits them.
const fs = require('node:fs'); const path = require('node:path'); const { execFile } = require('node:child_process'); const { createHash } = require('node:crypto');
const DIR = 'project-brief'; const LONG = 80; const DAY = 864e5;
const FILES = {
  'HUB.md': n => `# ${n}: hub\n\nRead this first. One page: where things are and which rules hold. Keep it under ${LONG} lines and link to longer notes instead of copying them.\n\n## What this is\n\n\n## Map\n\n<!-- One line per part: - Part: \`path/to/file\` (\`nameToSearchFor\`). Names instead of line numbers, because line numbers move. -->\n\n## Rules\n\n\n## Commands\n\n\n## More\n\n`,
  'PLAN.md': n => `# ${n}: plan\n\nWhat this project is for and how it gets there. The user and the project manager keep it current.\n\n## Goal\n\n\n## Plan\n\n`,
  'PROGRESS.md': () => `# Progress\n\nOne line per piece of work. When a piece is done and checked, tick it and add the date: \`- [x] Piece (2026-01-31)\`. A milestone is a heading with its pieces under it: \`## Milestone: Name (target 2026-02-28)\`; the target is optional.\n\n- [ ] Write the goal and the plan in PLAN.md\n`,
  'TODO.md': () => `# To do\n\nOpen questions and small jobs that are not part of the plan yet.\n\n`,
  'MEMORY.md': () => `# Memory\n\nDecisions and facts every chat in this project should know. One short line each, newest last, with the date.\n\n`,
};
const where = cwd => path.join(cwd, DIR);
const read = (cwd, f) => { try { const p = path.join(where(cwd), f); return fs.statSync(p).size > 1e6 ? '' : fs.readFileSync(p, 'utf8'); } catch { return ''; } }; // removed by hand
const day = (t = Date.now()) => { const d = new Date(t); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };
const git = (cwd, ...a) => new Promise(done => execFile('git', a, { cwd, windowsHide: true, timeout: 30000 }, (e, out) => done(e ? null : out.trim())));

async function add(cwd, name) {
  const d = where(cwd); if (!fs.existsSync(d)) await keepOut(cwd, true); fs.mkdirSync(d, { recursive: true }); // the user's notes do not end up in the project's git history unless they want that; said before the files are there, so they never show up as changes
  for (const [f, make] of Object.entries(FILES)) { try { fs.writeFileSync(path.join(d, f), make(name), { flag: 'wx' }); } catch (e) { if (e.code !== 'EEXIST') throw e; } }
  return d;
}

// --- git: are these notes part of what others get? ------------------------------------------------------------------
// null: no git here. out: git leaves them alone. in: they go along with the next commit, or are already in it (tracked).
async function shared(cwd) {
  if (await git(cwd, 'rev-parse', '--is-inside-work-tree') !== 'true') return null;
  if (await git(cwd, 'ls-files', '--', DIR)) return { state: 'in', tracked: true }; return { state: await git(cwd, 'check-ignore', '-q', `${DIR}/HUB.md`) === null ? 'in' : 'out' };
}
async function keepOut(cwd, yes) { // written to the repository's own exclude file, which is never shared itself
  const file = await git(cwd, 'rev-parse', '--git-path', 'info/exclude'); const base = await git(cwd, 'rev-parse', '--show-prefix'); if (file === null || base === null) return;
  const f = path.resolve(cwd, file); const line = `/${base}${DIR}/`; const was = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : ''; const l = was.split(/\r?\n/); if (l.includes(line) === yes) return;
  fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, yes ? was.replace(/([^\n])$/, '$1\n') + line + '\n' : l.filter(x => x !== line).join('\n'));
}

// --- reading --------------------------------------------------------------------------------------------------------
const BOX = /^(\s*[-*] \[)([ xX])(\]\s+)(.*?)\s*$/; const DATED = /\s*\((\d{4}-\d\d-\d\d)\)$/; const STONE = /^##+\s+Milestone:?\s+(.+?)\s*$/i; const TARGET = /\s*\((?:target|by|due):?\s+(\d{4}-\d\d-\d\d)\)$/i;
const real = d => d && !Number.isNaN(Date.parse(d)) ? d : null;
const piece = (raw, line) => { const m = raw.match(BOX); if (!m) return null; const date = m[4].match(DATED); return { line, raw, done: m[2] !== ' ', text: m[4].replace(DATED, ''), date: real(date?.[1]) }; };
function progress(text) {
  const loose = [], stones = []; let on = loose;
  text.split(/\r?\n/).forEach((raw, line) => {
    const s = raw.match(STONE); if (s) { const t = s[1].match(TARGET); stones.push({ line, raw, name: s[1].replace(TARGET, ''), target: real(t?.[1]), items: [] }); on = stones.at(-1).items; return; }
    if (/^##?\s/.test(raw)) { on = loose; return; } const p = piece(raw, line); if (p) on.push(p);
  });
  return { loose, stones };
}
const every = p => [...p.loose, ...p.stones.flatMap(s => s.items)];
function state(cwd) { const d = where(cwd); if (!fs.existsSync(d)) return null; const all = every(progress(read(cwd, 'PROGRESS.md'))); return { dir: d, total: all.length, done: all.filter(i => i.done).length }; }

// When a piece was ticked, for lines without a date. `log` belongs to the project and only grows by what is new; what was already ticked at the first look has no known day.
function watch(cwd, log) {
  const first = !log; const now = log ? { ...log } : {}; const seen = new Set(); let changed = first;
  for (const i of every(progress(read(cwd, 'PROGRESS.md')))) if (i.done) { const k = i.text.slice(0, 120); seen.add(k); if (!(k in now)) { now[k] = first ? '' : day(); changed = true; } }
  for (const k of Object.keys(now)) if (!seen.has(k)) { delete now[k]; changed = true; } return changed ? now : null;
}
// A milestone is reached when all its pieces are done. Until then the day is worked out from the pace so far: finished pieces per day, with everything that comes before it still to do.
function forecast(stones, all, today = day()) {
  const at = d => Date.parse(d); const days = all.filter(i => i.done && i.date && i.date <= today).map(i => i.date).sort(); const recent = days.filter(d => at(today) - at(d) <= 28 * DAY); const use = recent.length >= 3 ? recent : days;
  const span = use.length ? (at(today) - at(use[0])) / DAY + 1 : 0; const pace = use.length >= 3 && span >= 3 ? use.length / span : 0; let before = 0;
  for (const s of stones) {
    s.total = s.items.length; s.done = s.items.filter(i => i.done).length; const left = s.total - s.done; before += left;
    if (s.total && !left) { s.reached = s.items.every(i => i.date) ? s.items.map(i => i.date).sort().at(-1) : true; s.late = typeof s.reached === 'string' && s.target ? Math.max(0, Math.round((at(s.reached) - at(s.target)) / DAY)) : 0; continue; }
    if (!s.total) continue; s.overdue = !!s.target && s.target < today; if (!pace) { s.unsure = use.length < 3 ? 'pieces' : 'days'; continue; }
    const need = Math.ceil(before / pace); if (need > 730) { s.unsure = 'slow'; continue; } s.expected = day(at(today) + need * DAY + DAY / 2); s.late = s.target ? Math.round((at(s.expected) - at(s.target)) / DAY) : 0;
  }
  return pace;
}

const parts = text => { const out = {}; let k = null; text.split(/\r?\n/).forEach((raw, line) => { const h = raw.match(/^##\s+(.+?)\s*$/); if (h) out[k = h[1].toLowerCase()] = { line, lines: [] }; else if (k) out[k].lines.push({ raw, line }); }); return out; };
const bullets = s => (s?.lines || []).map(l => ({ ...l, text: l.raw.match(/^\s*[-*]\s+(.+?)\s*$/)?.[1] })).filter(l => l.text);
const prose = s => (s?.lines || []).map(l => l.raw).join('\n').replace(/<!--[^]*?-->/g, '').trim();
const inside = (cwd, p) => { if (/^[\\/]|^[a-z]:|\0/i.test(p)) return null; const f = path.resolve(cwd, p); const r = path.relative(cwd, f); return r.startsWith('..') || path.isAbsolute(r) ? null : f; };
const FILE = /^[\w@.-]*\.(c|m)?(js|ts)x?$|^[\w@.-]+\.(json[cl5]?|md|mdx|txt|html?|s?css|sass|less|vue|svelte|astro|py|ipynb|rb|php|java|kts?|swift|go|rs|c|cc|cpp|cxx|h|hpp|mm|cs|fs|vb|lua|dart|ex|exs|erl|scala|clj|r|jl|pl|sh|bash|zsh|ps1|psm1|bat|cmd|ya?ml|toml|ini|cfg|conf|env|xml|svg|png|jpe?g|gif|webp|ico|csv|tsv|sql|graphql|proto|lock|gradle|tf|uproject|uplugin|uasset|umap|blend|fbx|glb|sln|csproj|vcxproj|plist)$/i;
const last = p => p.split(/[\\/]/).pop();
// A path or a file name, not a piece of code such as api.call or a kind such as text/html.
const pathy = (t, cwd) => { if (/\s|[()<>|"=;$~]|^@/.test(t) || /^\w+:\/\//.test(t)) return false; if (!/[\\/]/.test(t)) return FILE.test(t); if (FILE.test(last(t)) || /[\\/]$/.test(t)) return true; const top = t.split(/[\\/]/).find(x => x && x !== '.'); return !!top && !/[*{]/.test(top) && fs.existsSync(path.join(cwd, top)); };
// Is there a file of this name anywhere in the project? Notes often leave the folder out. Big projects are looked through for a moment only, and then count as "yes".
function somewhere(cwd, name) {
  const end = Date.now() + 250; const todo = [cwd]; while (todo.length) { if (Date.now() > end) return true; const d = todo.shift(); let l; try { l = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; } for (const e of l) { if (e.name === name) return true; if (e.isDirectory() && !['node_modules', '.git', 'dist', 'build'].includes(e.name)) todo.push(path.join(d, e.name)); } } return false;
}
// Checks one line of the map: do its files still exist, and do the names in brackets behind them still occur there?
function check(cwd, text) {
  const gone = []; const links = [...text.matchAll(/\]\(([^)#\s]+)[^)]*\)/g)].map(m => m[1]).filter(l => !/^\w+:/.test(l)); const paths = []; let beside = null;
  const there = p => { // the file or folder, null when it is not looked at, false when it is gone
    const star = p.search(/[*{]/); const q = star < 0 ? p : p.slice(0, star).replace(/[^\\/]*$/, '') || '.'; const f = inside(cwd, q); if (!f) return null; if (fs.existsSync(f)) return f;
    if (!/[\\/]/.test(p)) { for (const d of [beside, where(cwd)]) if (d && fs.existsSync(path.join(d, q))) return path.join(d, q); if (somewhere(cwd, q)) return null; } return false;
  };
  for (const l of links) { const f = inside(where(cwd), l); if (!(f && fs.existsSync(f)) && !(inside(cwd, l) && fs.existsSync(inside(cwd, l)))) { const up = path.resolve(where(cwd), l); const r = path.relative(cwd, up); if (!r.startsWith('..') && !path.isAbsolute(r) && !fs.existsSync(up)) gone.push(l); } else paths.push(l); }
  let named = 0, latest = ''; // up to here the text has been read as names behind a file
  for (const m of text.matchAll(/`([^`]+)`/g)) {
    const t = m[1].trim(); if (m.index < named || !pathy(t, cwd)) continue; paths.push(t); const f = there(t); if (f === false) { if (/[\\/]/.test(t) || !latest.includes(t)) gone.push(t); continue; } // a file the program makes itself is named in its code if (!f) continue;
    let s, body = null; try { s = fs.statSync(f); if (s.isDirectory()) { beside = f; continue; } beside = path.dirname(f); if (s.size < 3e6) latest = body = fs.readFileSync(f, 'utf8'); } catch { continue; /* not readable */ }
    const from = m.index + m[0].length; const br = text.slice(from).match(/^\s*\(((?:[^()]|\(\))*)\)/); if (!br || body === null) continue; named = from + br[0].length;
    for (const n of br[1].matchAll(/`([^`]+)`/g)) { const name = n[1].trim(); if (!body.includes(name.replace(/\(\)$/, '')) && !(pathy(name, cwd) && there(name) !== false)) gone.push(name); }
  }
  return { gone, paths };
}
function hub(cwd) {
  const text = read(cwd, 'HUB.md'); if (!text) return null; const s = parts(text); const map = bullets(s.map).map(l => ({ ...l, ...check(cwd, l.text) }));
  return { about: prose(s['what this is']), map, rules: bullets(s.rules), commands: bullets(s.commands), more: bullets(s.more).map(l => ({ ...l, ...check(cwd, l.text) })), lines: text.trimEnd().split('\n').length, long: text.trimEnd().split('\n').length > LONG };
}
async function board(cwd, log) {
  const s = state(cwd); if (!s) return null; const p = progress(read(cwd, 'PROGRESS.md')); const all = every(p); for (const i of all) if (i.done && !i.date) i.date = log?.[i.text.slice(0, 120)] || null;
  const pace = forecast(p.stones, all); const plan = parts(read(cwd, 'PLAN.md')); const todo = read(cwd, 'TODO.md').split(/\r?\n/).map((raw, line) => piece(raw, line) || (/^\s*[-*]\s+\S/.test(raw) ? { line, raw, done: false, text: raw.replace(/^\s*[-*]\s+/, '').trim() } : null)).filter(Boolean);
  const memory = read(cwd, 'MEMORY.md').split(/\r?\n/).map(l => l.match(/^\s*[-*]\s+(.+?)\s*$/)?.[1]).filter(Boolean);
  return { ...s, goal: prose(plan.goal), pace, stones: p.stones, loose: p.loose, todo, memory: memory.slice(-8).reverse(), remembered: memory.length, hub: hub(cwd), git: await shared(cwd) };
}

// --- editing from the project page ----------------------------------------------------------------------------------
// Chats write these files too, so every edit names the line it saw and is refused when that line has changed since.
const one = t => { const s = String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, 1000); if (!s) throw new Error('Write something first.'); return s; };
const isDay = d => { if (!d) return null; if (!/^\d{4}-\d\d-\d\d$/.test(d) || !real(d)) throw new Error('Write the date as year-month-day, for example 2027-01-31.'); return d; };
function edit(cwd, e) {
  const file = { tick: e.file || 'PROGRESS.md', piece: 'PROGRESS.md', stone: 'PROGRESS.md', todo: 'TODO.md', rule: 'HUB.md', goal: 'PLAN.md', line: e.file }[e.do]; if (!Object.hasOwn(FILES, file || '')) throw new Error('Not a file of the project brief.');
  const f = path.join(where(cwd), file); let text; try { text = fs.readFileSync(f, 'utf8'); } catch { if (!fs.existsSync(where(cwd))) throw new Error('This project has no brief.'); text = FILES[file]('Project'); }
  const nl = text.includes('\r\n') ? '\r\n' : '\n'; const l = text.split(/\r?\n/); const stale = () => { throw new Error('A chat changed this in the meantime. Look at it again and repeat the change.'); };
  const at = () => { if (typeof e.was !== 'string') stale(); if (l[e.line] === e.was) return e.line; const i = l.indexOf(e.was); if (i < 0 || l.indexOf(e.was, i + 1) >= 0) stale(); return i; }; // moved by lines added above it is fine
  const end = from => { let i = from + 1; while (i < l.length && !/^##?\s/.test(l[i])) i++; while (i > from + 1 && !l[i - 1].trim()) i--; return i; }; const put = (i, t, head) => l.splice(i, 0, ...(head && l[i - 1]?.trim() && !/^\s*[-*]\s/.test(l[i - 1]) ? ['', t] : [t]));
  const section = name => { let i = l.findIndex(x => x.toLowerCase().replace(/\s+/g, ' ').trim() === `## ${name}`); if (i < 0) { while (l.length && !l.at(-1).trim()) l.pop(); l.push('', `## ${name[0].toUpperCase()}${name.slice(1)}`, ''); i = l.length - 2; } return i; };
  if (e.do === 'tick') { const i = at(); const p = piece(l[i], i); if (p) { const m = l[i].match(BOX); l[i] = `${m[1]}${e.done ? 'x' : ' '}${m[3]}${p.text}${e.done ? ` (${p.date || day()})` : ''}`; } else if (/^\s*[-*]\s+\S/.test(l[i])) l[i] = l[i].replace(/^(\s*[-*])\s+(.*?)\s*$/, `$1 [${e.done ? 'x' : ' '}] $2${e.done ? ` (${day()})` : ''}`); else stale(); }
  else if (e.do === 'line') { const i = at(); if (e.text === null) l.splice(i, 1); else { const m = l[i].match(/^(\s*[-*]\s+(?:\[[ xX]\]\s+)?)/); if (!m) stale(); const d = m[1].includes('[') && l[i].match(DATED); l[i] = m[1] + one(e.text) + (d ? ` (${d[1]})` : ''); } }
  else if (e.do === 'piece') { const t = `- [ ] ${one(e.text)}`; if (e.was) put(end(at()), t, true); else { const s = l.findIndex(x => /^##\s/.test(x)); let i = s < 0 ? l.length : s; while (i > 0 && !l[i - 1].trim()) i--; put(i, t, true); } }
  else if (e.do === 'stone') { const d = isDay(e.target); const h = `## Milestone: ${one(e.name)}${d ? ` (target ${d})` : ''}`; if (e.was) l[at()] = h; else { while (l.length && !l.at(-1).trim()) l.pop(); l.push('', h, '', ''); } }
  else if (e.do === 'todo') { let i = l.length; while (i > 0 && !l[i - 1].trim()) i--; put(i, `- [ ] ${one(e.text)}`, true); }
  else if (e.do === 'rule') put(end(section('rules')), `- ${one(e.text)}`, true);
  else if (e.do === 'goal') { const s = section('goal'); const p = parts(l.join('\n')).goal; if (prose(p) !== (e.was || '')) stale(); const t = String(e.text || '').trim().replace(/^#/gm, '\\#').slice(0, 4000); l.splice(s + 1, p.lines.length, '', ...t.split(/\r?\n/), ''); if (s + 1 + p.lines.length >= l.length) l.push(''); }
  fs.writeFileSync(f, l.join(nl).replace(/(\r?\n)+$/, nl)); return true;
}

// --- what the chats are told ----------------------------------------------------------------------------------------
// The hub page for the instructions of a chat. A chat keeps the page it began with, because every change of the instructions makes the AI read the whole conversation anew.
// folder: where those pages are kept, one file for all chats that began with the same page.
function page(folder, chat, project) {
  const file = id => path.join(folder, id + '.md');
  if (chat.hub?.of !== project.id || !chat.session && !chat.forkFrom) {
    if (chat.session || chat.forkFrom) return ''; chat.hub = null; let t; try { t = fs.readFileSync(path.join(where(project.cwd), 'HUB.md'), 'utf8').replace(/<!--[^]*?-->\n?/g, '').replace(/\r/g, '').trim(); } catch { return ''; }
    if (t.length > 12000 || !/^\s*[-*]\s+\S/m.test(t)) return ''; // too long to give to every chat, or still empty: read when needed
    const id = createHash('sha256').update(t).digest('hex').slice(0, 20); try { fs.mkdirSync(folder, { recursive: true }); fs.writeFileSync(file(id), t); } catch { return ''; } chat.hub = { of: project.id, id };
  }
  try { return fs.readFileSync(file(chat.hub.id), 'utf8'); } catch { return ''; }
}
const guide = (name, dir, manager, hubby = true, page = '') => `\n\nThis chat belongs to the Uniroof project "${name}". Its brief is in ${dir}.
- ${page ? `Its hub page is at the end of these instructions, as it was when this chat began. Go straight to the files it names instead of searching the project, and follow its rules. If a file is not where the page says, look at HUB.md again.` : hubby ? 'Before your first piece of work on this project\'s files, read HUB.md there: one page that says where things are and which rules hold. Go straight to the files it names instead of searching the project, and follow its rules.' : 'It has no HUB.md yet.'}
- Open the others only when the work needs them: PLAN.md (goal and plan), PROGRESS.md (pieces of work and milestones), TODO.md (open questions and small jobs), MEMORY.md (decisions and facts).
- When you finish a piece of work that PROGRESS.md lists and have checked it, tick its box there with the date: - [x] Piece (2026-01-31). Questions and small fixes need no entry. Add decisions and facts that later work needs to MEMORY.md, one short dated line each.
- When you move, rename or add a part that HUB.md names or should name, correct that line. Use file paths and the names of functions or classes, not line numbers, and keep it under ${LONG} lines.
- Do not rewrite PLAN.md or the rules in HUB.md unless the user asks for it.` + (manager ? `
- You keep the brief current: update PLAN.md when the user changes direction, add a PROGRESS.md line for each piece you hand out, group pieces under milestones (## Milestone: Name (target 2026-02-28), only with a date the user gave), and keep TODO.md tidy.` : '') + (page ? `\n\n<project-hub file="${path.join(dir, 'HUB.md')}">\n${page}\n</project-hub>` : '');
const draft = (dir, again) => again ? `Some lines in ${dir}${path.sep}HUB.md point to files or names that no longer exist, or it has grown too long. Check every line of its Map, More and Commands against the project, correct or remove what is wrong, and add important parts that are missing. Keep it under ${LONG} lines. Leave the Rules as they are. Change no other file. Tell me briefly what you corrected.`
  : `Write the hub of this project: ${dir}${path.sep}HUB.md. It is the one page every chat reads first, so that it can go straight to the right file instead of searching.
Look at the folder structure, the README and other notes, the build and package files, and the first lines of the main source files. Do not read everything.
Fill in these headings, under ${LONG} lines in all:
- What this is: two or three sentences.
- Map: one line per part, in the form "- Part: \`path/to/file\` (\`functionOrClassName\`): what to know before touching it". Paths start at the project folder. No line numbers. Name the 10 to 30 parts someone is most likely to look for.
- Rules: only rules you find written down in the project, such as in CLAUDE.md, AGENTS.md or CONTRIBUTING. When there is such a file, point to it instead of copying it. Do not make up rules, and keep any that are already there.
- Commands: how to start, test and build, only what the project really has.
- More: links to longer notes.
Change no other file. When you are done, tell me in a few lines what you were unsure about, so that I can correct it.`;
module.exports = { add, state, board, edit, watch, shared, keepOut, guide, page, draft, check, progress, forecast, day, has: (cwd, f) => fs.existsSync(path.join(where(cwd), f)), DIR };
