'use strict';
// Hard blocks: places and commands the user has ruled out for every chat in a project, in every access mode.
// First line: each step of Claude and GPT is checked here before it runs. Second line: protected files are compared after each answer,
// because a script can change a file without the command showing it.
const fs = require('node:fs'); const fsp = fs.promises; const path = require('node:path'); const os = require('node:os'); const crypto = require('node:crypto');
const { WIN, fold } = require('./platform.cjs');
const uid = () => crypto.randomBytes(4).toString('hex'); const slash = p => p.replace(/\\/g, '/');
const within = (f, dir) => { const r = path.relative(fold(dir), fold(f)); return !r || r !== '..' && !r.startsWith('..' + path.sep) && !path.isAbsolute(r); };
// The real folder behind links, also for files that do not exist yet.
function real(p) { let rest = []; for (let at = p; ; at = path.dirname(at)) { try { return path.join(fs.realpathSync.native(at), ...rest); } catch { /* not there yet */ } if (path.dirname(at) === at) return p; rest.unshift(path.basename(at)); } }

// --- the list the user keeps ----------------------------------------------------------------------------------
// { id, kind: 'place', place, access: 'read' | 'none' } or { id, kind: 'command', command }. Places inside the project are kept relative to it.
// keep: a place that is closed stays closed when it is given again with less (for lists that do not come from the user)
function tidy(list, cwd, keep) {
  const out = [];
  for (const b of Array.isArray(list) ? list : []) {
    const id = /^\w{1,16}$/.test(b?.id || '') ? b.id : uid();
    if (b?.kind === 'command') {
      const command = String(b.command || '').replace(/\s+/g, ' ').trim().slice(0, 200); if (!command) throw new Error('Write the command to block, for example: git push');
      if (/[;&|<>\n]/.test(command)) throw new Error('Block one command at a time, without ; & | or >.');
      if (!out.some(x => x.command === command)) out.push({ id, kind: 'command', command });
    } else if (b?.kind === 'place') {
      const text = String(b.place || '').trim().replace(/^["']|["']$/g, ''); if (!text) throw new Error('Choose the file or folder to block.'); if (/[*?]/.test(text)) throw new Error('Choose one file or folder. Patterns with * are not possible here.');
      const abs = path.resolve(cwd, text); if (within(cwd, abs)) throw new Error('That would block the whole project folder. Choose something inside it.');
      const place = within(abs, cwd) ? slash(path.relative(cwd, abs)) : abs; const access = b.access === 'none' ? 'none' : 'read';
      const same = out.find(x => x.kind === 'place' && fold(x.place) === fold(place)); if (same) same.access = keep && same.access === 'none' ? 'none' : access; else out.push({ id, kind: 'place', place, access });
    }
  }
  return out;
}
const say = b => b.kind === 'command' ? `the command "${b.command}"` : `${b.access === 'none' ? 'any access to' : 'changes to'} ${b.place}`;
function guide(list) {
  if (!list?.length) return '';
  return `\n\n# Blocked by the user
The user has blocked these for every chat in this project, whatever the access mode:
${list.map(b => '- ' + say(b)).join('\n')}
Uniroof refuses steps that go against this. Do not look for another way around a block, such as a script, another tool, another chat or another computer. When the work needs something that is blocked, do the rest, then tell the user what you need and why. Only the user can lift a block, in the project's dashboard.`;
}

// --- reading a command line -----------------------------------------------------------------------------------
// Good enough to see which programs run on which files. Not a full shell: what it misses is caught by the comparison afterwards.
function segments(text) {
  const out = []; let seg = { words: [], to: [], docs: [] }, w = null, quote = '', redirect = false; const waiting = []; const s = text.replace(/[`\\]\r?\n/g, ' ').replace(/\r/g, '');
  const word = () => { if (w !== null) { if (redirect) { if (!/^&?\d*$/.test(w)) seg.to.push(w); } else seg.words.push(w); redirect = false; } w = null; };
  const end = () => { word(); redirect = false; if (seg.words.length || seg.to.length) out.push(seg); seg = { words: [], to: [], docs: [] }; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) { if (c === quote) quote = ''; else if (c === '\\' && quote === '"' && /["\\$`]/.test(s[i + 1] || '') && s[i + 1] !== '\\') w += s[++i]; else w += c; continue; }
    if (c === '"' || c === "'") { quote = c; w ??= ''; continue; }
    if (c === '\\' && /[\s"']/.test(s[i + 1] || '')) { w = (w ?? '') + s[++i]; continue; }
    if (c === '<' && s[i + 1] === '<' && s[i + 2] !== '<') { const m = s.slice(i).match(/^<<-?\s*(["']?)([\w-]+)\1/); if (m) { word(); waiting.push([seg, m[2]]); i += m[0].length - 1; continue; } }
    if (c === '\n') { const l = waiting.splice(0); end(); for (const [of, mark] of l) { const rest = s.slice(i + 1); const m = rest.match(new RegExp(`^[\\t ]*${mark}[\\t ]*$`, 'm')); const n = m ? m.index : rest.length; of.docs.push(rest.slice(0, n)); i += n + (m ? m[0].length : 0); } continue; }
    if (c === '>') { if (/^[\d*]?$/.test(w ?? '')) w = null; word(); redirect = true; if (s[i + 1] === '>') i++; continue; }
    if (c === '&' && (redirect || s[i + 1] === '>')) { if (redirect) w = '&'; continue; }
    if (/[;|&(){}]/.test(c) && !(c === '{' && w?.endsWith('$')) && !(c === '}' && w?.includes('${'))) { if (c === '(' && w?.endsWith('$')) w = w.slice(0, -1) || null; end(); continue; }
    if (c === '#' && w === null) { while (i + 1 < s.length && s[i + 1] !== '\n') i++; continue; }
    if (/\s/.test(c)) { word(); continue; }
    w = (w ?? '') + c;
  }
  end(); return out;
}
const base = w => (w || '').replace(/^.*[\\/]/, '').replace(/\.(exe|cmd|bat|com|ps1)$/i, '').toLowerCase();
const PREFIX = new Set(['sudo', 'env', 'command', 'exec', 'time', 'nohup', 'nice', 'call', 'start', 'xargs', 'timeout', 'then', 'do', 'else', 'if', 'while', 'until', '!', '.', 'start-process', 'builtin', 'winpty', 'stdbuf']);
function program(words) { let i = 0, after = false; for (; i < words.length; i++) { const w = words[i]; if (PREFIX.has(base(w))) after = true; else if (!(/^\w+=/.test(w) || after && /^(-|\d+[smh]?$)/.test(w))) break; } return words.slice(i); }
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'fish', 'powershell', 'pwsh', 'cmd', 'wsl', 'eval', 'invoke-expression', 'iex']); const CODE = new Set(['node', 'python', 'python3', 'py', 'perl', 'ruby', 'php', 'deno', 'bun', 'tsx']);
const REMOVE = new Set(['rm', 'del', 'erase', 'rmdir', 'rd', 'mv', 'move', 'ren', 'rename', 'remove-item', 'ri', 'move-item', 'mi', 'rename-item', 'rni', 'shred', 'unlink', 'trash']);
const COPY = new Set(['cp', 'copy', 'xcopy', 'robocopy', 'copy-item', 'cpi', 'rsync', 'ln', 'install', 'scp']);
const WRITE = new Set([...REMOVE, 'touch', 'mkdir', 'md', 'tee', 'tee-object', 'truncate', 'dd', 'chmod', 'chown', 'chattr', 'icacls', 'attrib', 'patch', 'set-content', 'sc', 'add-content', 'ac', 'out-file', 'new-item', 'ni', 'clear-content', 'clc', 'set-itemproperty', 'set-acl', 'unzip', 'expand-archive', 'nano', 'vim', 'vi', 'notepad']);
const GIT = new Set(['checkout', 'restore', 'rm', 'mv', 'clean', 'apply']); const CODEWRITES = /writ|append|unlink|\brm|remove|renam|delete|copy|mkdir|truncat|replace_text|move|\bopen\([^)]*,\s*(mode\s*=\s*)?['"][wax]|['"][wax]b?['"]/i;

// A blocked command: its words in order at the start of a step, with only options in between. "rm -rf" also covers "rm -r -f".
function runs(words, command) {
  const want = segments(command)[0]?.words || []; const has = program(words); if (!has.length || base(has[0]) !== base(want[0])) return false; let i = 1; const rest = has.slice(1);
  for (const w of want.slice(1)) {
    if (/^-[a-zA-Z]+$/.test(w)) { if (!rest.some(x => fold(x) === fold(w)) && ![...w.slice(1)].every(l => rest.some(x => /^-[a-zA-Z]+$/.test(x) && x.includes(l)))) return false; continue; }
    if (w[0] === '-') { if (!rest.some(x => x === w || x.startsWith(w + '='))) return false; continue; }
    while (i < has.length && has[i].toLowerCase() !== w.toLowerCase() && (has[i][0] === '-' || has[i - 1][0] === '-')) i++;
    if (i >= has.length || has[i].toLowerCase() !== w.toLowerCase()) return false; i++;
  }
  return true;
}

// --- the check before each step -------------------------------------------------------------------------------
// blocks: the project's list. at: { cwd: folder of the chat, root: folder of the project, copy: the chat's separate copy, if it has one }.
// Returns null, { block, note } when it is refused, or { input } when the step goes on without the blocked place.
class Check {
  constructor(blocks, at) {
    this.cwd = at.cwd; this.blocks = blocks; this.commands = blocks.filter(b => b.kind === 'command'); this.places = [];
    for (const b of blocks) if (b.kind === 'place') for (const root of new Set([at.root, at.copy].filter(Boolean))) { const abs = path.resolve(root, b.place); if (path.isAbsolute(b.place) && root !== at.root) continue; this.places.push({ b, abs, real: real(abs), root }); }
  }
  file(text, cwd = this.cwd) {
    let t = String(text).trim(); if (/^file:\/\//i.test(t)) { try { t = require('node:url').fileURLToPath(t); } catch { return null; } } else if (/^[a-z][\w+.-]+:\/\//i.test(t)) return null;
    t = t.replace(/^~(?=$|[\\/])|^\$HOME\b|^\$\{HOME\}|^\$env:USERPROFILE\b|^%USERPROFILE%/i, () => os.homedir()).replace(/^(\$PWD|\$\{PWD\})(?=$|[\\/])/i, () => cwd).replace(/^Microsoft\.PowerShell\.Core\\FileSystem::/i, ''); if (WIN) t = t.replace(/^\/(?:mnt\/|cygdrive\/)?([a-z])(?=\/|$)/i, '$1:/');
    if (!t || t.includes('\0')) return null; try { return path.resolve(cwd, t); } catch { return null; }
  }
  // The place a path falls in. up: also when the path is a folder around it, for steps that remove or move whole folders.
  hit(text, { cwd, up, only } = {}) {
    const wild = String(text).search(/[*?]/); let names = null, t = String(text); if (wild >= 0) { const cut = Math.max(t.lastIndexOf('/', wild), t.lastIndexOf('\\', wild)); names = t.slice(cut + 1).split(/[\\/]/)[0]; t = t.slice(0, cut + 1) || '.'; }
    const f = this.file(t, cwd); if (!f) return null; const r = real(f);
    for (const p of this.places) {
      if (only && p.b.access !== only) continue; if (within(f, p.abs) || within(r, p.real)) return p.b; const inFolder = within(p.abs, f) ? path.relative(f, p.abs) : within(p.real, r) ? path.relative(r, p.real) : null; if (inFolder === null) continue;
      if (names === null) { if (up) return p.b; continue; }
      const like = new RegExp('^' + names.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*').replace(/\?/g, '.') + '$', WIN ? 'i' : ''); if (like.test(inFolder.split(path.sep)[0]) && (up || !inFolder.includes(path.sep))) return p.b;
    }
    return null;
  }
  mentions(text, only) { // for scripts written into a command: is the place named in there?
    const t = fold(slash(text.replace(/\\\\/g, '\\'))); for (const p of this.places) { if (only && p.b.access !== only) continue; for (const n of new Set([slash(p.b.place), slash(p.abs), slash(p.real)])) { const x = fold(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); if (new RegExp(`(^|[\\s"'\`(=,/])${x}($|[\\s"'\`),;/])`).test(t)) return p.b; } } return null;
  }
  code(text) { return this.mentions(text, 'none') || (CODEWRITES.test(text) ? this.mentions(text, 'read') : null); }
  command(text, cwd = this.cwd, deep = 0) {
    if (deep > 4) return null; const vars = new Map(); const put = w => w.replace(/\$\{?(\w+)\}?/g, (all, n) => vars.get(n.toLowerCase()) ?? all);
    if (/::\w/.test(text)) { const b = this.code(text); if (b) return b; }
    for (const m of text.matchAll(/\$\(([^()]+)\)|`([^`\n]+)`/g)) { const b = this.command(m[1] || m[2], cwd, deep + 1); if (b) return b; }
    for (const seg of segments(text)) {
      for (const w of seg.words) { const m = w.match(/^(?:export\s+)?(\w+)=(.+)$/); if (m) vars.set(m[1].toLowerCase(), m[2]); } if (/^\$\w+$/.test(seg.words[0] || '') && seg.words[1] === '=') { vars.set(seg.words[0].slice(1).toLowerCase(), put(seg.words.slice(2).join(' '))); seg.words = seg.words.slice(2); }
      const words = program(seg.words.map(put)); const name = base(words[0]); const args = words.slice(1);
      for (const b of this.commands) if (runs(words, b.command)) return b;
      for (const t of seg.to) { const b = this.hit(put(t), { cwd }); if (b) return b; }
      if (['cd', 'chdir', 'pushd', 'set-location', 'sl'].includes(name)) { const to = args.find(a => a[0] !== '-' && !/^\/d$/i.test(a)); const f = to && this.file(to, cwd); if (f) { const b = this.hit(to, { cwd, only: 'none' }); if (b) return b; cwd = f; } continue; }
      if (SHELLS.has(name)) { const i = args.findIndex(a => /^(-\w*c|-command|\/c|\/k)$/i.test(a)); const inner = i >= 0 ? args.slice(i + 1).join(' ') : /eval|expression|iex/.test(name) || /\s/.test(args[0] || '') ? args.join(' ') : ''; const b = inner && this.command(inner, cwd, deep + 1) || seg.docs.map(d => this.command(d, cwd, deep + 1)).find(Boolean); if (b) return b; }
      if (CODE.has(name)) { const b = [...args.filter((a, i) => /^(-\w*[cepr]|--eval|--print)$/.test(args[i - 1] || '')), ...seg.docs].map(d => this.code(d)).find(Boolean); if (b) return b; }
      if (!this.places.length) continue;
      const loose = words.flatMap(w => /^!|^:!|^:\(exclude|^-{1,2}exclude|^-g!/i.test(w) || /^(-g|--glob|--exclude(-dir)?|-exclude|--iglob)$/i.test(words[words.indexOf(w) - 1] || '') ? [] : w[0] === '-' ? (w.includes('=') ? [w.slice(w.indexOf('=') + 1)] : []) : w.split(',')).filter(Boolean);
      for (const w of loose) { const b = this.hit(w, { cwd, only: 'none' }); if (b) return b; } // no access: not even named
      const sub = name === 'git' ? args.find((a, i) => a[0] !== '-' && !['-C', '-c'].includes(args[i - 1])) : ''; const far = REMOVE.has(name) || sub === 'rm' || sub === 'mv'; const files = loose.slice(1);
      const changes = WRITE.has(name) || GIT.has(sub) || name === 'sed' && args.some(a => /^-\w*i|^--in-place/.test(a)) || name === 'perl' && args.some(a => /^-\w*i/.test(a)) || name === 'find' && args.some(a => /^-(delete|exec|execdir|ok)$/.test(a)) && /-delete|\b(rm|mv|sed|truncate|chmod)\b/.test(args.join(' '));
      if (changes) for (const w of files) { const b = this.hit(w, { cwd, up: far }); if (b) return b; }
      if (COPY.has(name)) { const n = args.findIndex(a => /^(-destination|-t|--target-directory)$/i.test(a)); const to = n >= 0 ? args[n + 1] : name === 'robocopy' ? files[1] : files.at(-1); const b = to && this.hit(to, { cwd }); if (b) return b; }
      const searches = ['grep', 'egrep', 'fgrep'].includes(name) && args.some(a => /^-\w*[rR]|^--recursive/.test(a)) || name === 'rg' || name === 'ag' || name === 'findstr' && args.some(a => /^\/s$/i.test(a)) || sub === 'grep';
      if (searches) { const all = words.join(' '); const where = files.slice(1).filter(w => { const f = this.file(w, cwd); return f && fs.existsSync(f); }); for (const w of where.length ? where : ['.']) for (const p of this.places) { if (p.b.access !== 'none') continue; const f = this.file(w, cwd); if (!f || !within(p.abs, f)) continue; const inside = path.relative(f, p.abs).split(path.sep); if (all.includes(path.basename(p.abs))) continue; if ((name === 'rg' || name === 'ag') && inside.some(x => x[0] === '.') && !/\s(--hidden|-\.|-\w*uu)/.test(all)) continue; return { ...p.b, hint: `Leave it out of the search, for example with ${name === 'grep' ? `--exclude-dir="${path.basename(p.abs)}" --exclude="${path.basename(p.abs)}"` : `-g "!${p.b.place}"`}.` }; } }
    }
    return null;
  }
  patch(text) { for (const m of text.matchAll(/^\*\*\* (?:(?:Add|Update|Delete) File|Move to): (.+)$/gm)) { const b = this.hit(m[1]); if (b) return b; } return null; }
  tool(name, input) {
    const i = input || {}; const refuse = b => b ? { block: b, note: `The user has blocked ${say(b)} in Uniroof, so this step was not carried out. ${b.hint || 'Do not look for another way around it. Tell the user if you need it.'}` } : null;
    if (name === 'apply_patch') return refuse(this.patch(String(i.command ?? i.patch ?? i.input ?? '')));
    if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(name)) return refuse(this.hit(i.file_path || i.notebook_path || ''));
    if (['Read', 'Glob', 'Grep'].includes(name)) {
      const own = i.file_path || i.path; const b = own && this.hit(own, { only: 'none' }); if (b) return refuse(b); if (name !== 'Grep') return refuse(i.pattern && this.hit(path.join(i.path || '.', i.pattern), { only: 'none' }));
      const from = this.file(i.path || '.'); const out = this.places.filter(p => p.b.access === 'none' && from && within(p.abs, from)).map(p => slash(path.relative(from, p.abs)).replace(/[[\]{}]/g, '?')); if (!out.length || !within(from, this.cwd)) return null;
      return { input: { ...i, glob: [i.glob, ...out.flatMap(p => [`!${p.replace(/\s/g, '?')}`, `!${p.replace(/\s/g, '?')}/**`])].filter(Boolean).join(' ') } };
    }
    if (/__(send_message|start_helper|start_chat|list_chats|read_chat)$/.test(name) || ['Agent', 'Task', 'TodoWrite', 'TaskCreate', 'TaskUpdate', 'AskUserQuestion', 'ExitPlanMode', 'WebSearch', 'Skill'].includes(name)) return null;
    // Everything else, such as tools the user added: commands as commands, and values that look like files as files.
    const writes = /writ|edit|creat|delet|remov|mov|renam|save|updat|put|patch|fetch|download|append|copy/i.test(name.replace(/^mcp__[^_]+__/, ''));
    const look = (v, key) => {
      if (Array.isArray(v)) { if (/^(command|cmd|args|argv)$/i.test(key) && v.every(x => typeof x === 'string')) return this.command(v.map(x => /\s/.test(x) ? `"${x}"` : x).join(' ')); return v.map(x => look(x, key)).find(Boolean); } if (v && typeof v === 'object') return Object.entries(v).map(([k, x]) => look(x, k)).find(Boolean); if (typeof v !== 'string' || v.length > 50000) return null;
      if (/^(command|cmd|script|shell)$/i.test(key)) return this.command(v); if (!/path|file|dir|folder|uri|url|source|destination|target|^to$|^from$/i.test(key)) return null; return this.hit(v, writes ? { up: /delet|remov|mov|renam/i.test(name) } : { only: 'none' });
    };
    return refuse(Object.entries(i).map(([k, v]) => look(v, k)).find(Boolean));
  }
}

// --- after each answer ----------------------------------------------------------------------------------------
const SKIP = new Set(['.git', 'node_modules']); const EACH = 20e6, ALL = 200e6, MANY = 5000, KEEP = 14 * 864e5;
class Guard {
  constructor(hub, dir) { this.hub = hub; this.dir = dir; this.now = new Map(); }
  of(c) { const p = c?.projectId && this.hub.projects.find(x => x.id === c.projectId); return p?.blocks?.length ? p : null; }
  list(c) { return this.of(c)?.blocks || []; }
  check(c) { const p = this.of(c); return p && new Check(p.blocks, { cwd: c.cwd, root: p.cwd, copy: c.copyOf ? c.cwd : null }); }
  // One step of a chat, before it runs. Never throws: a step that cannot be checked is refused.
  tool(c, name, input) { try { return this.check(c)?.tool(name, input) || null; } catch (e) { return { block: null, note: `Uniroof could not check this step against the user's blocks (${e.message}), so it was not carried out.` }; } }

  async files(places) {
    const out = new Map(); for (const p of places) { const walk = async f => { if (out.size >= MANY) return; let s; try { s = await fsp.lstat(f); } catch { return; } if (s.isDirectory()) { for (const n of await fsp.readdir(f).catch(() => [])) if (!SKIP.has(n)) await walk(path.join(f, n)); } else if (s.isFile() && !out.has(f)) out.set(f, { size: s.size, time: s.mtimeMs, keep: p.b.access === 'read' }); }; await walk(p.abs); } return out;
  }
  async look(k, places) { // the files as they are now, with a copy of each that can be put back
    const dir = path.join(this.dir, k.id); const was = k.files || new Map(); const l = await this.files(places); let total = 0; await fsp.mkdir(dir, { recursive: true });
    for (const [f, s] of l) {
      if (!s.keep || s.size > EACH || (total += s.size) > ALL) continue; const name = crypto.createHash('sha1').update(`${fold(f)}|${s.size}|${s.time}`).digest('hex'); const old = was.get(f);
      if (old?.copy === name) { s.copy = name; continue; } try { await fsp.access(path.join(dir, name)); s.copy = name; } catch { try { await fsp.copyFile(f, path.join(dir, name)); s.copy = name; } catch { /* in use just now */ } }
    }
    return l;
  }
  async before(c) {
    const ch = this.check(c); if (!ch?.places.length) return; const id = `${c.projectId}${c.copyOf ? '-' + c.id : ''}`; let k = this.now.get(id); if (!k) this.now.set(id, k = { id, busy: 0, files: null });
    if (!k.busy++) k.ready = this.look(k, ch.places).then(l => { k.files = l; }); c.id && (k.chats ||= new Set()).add(c.id); await k.ready;
  }
  async after(c) {
    const k = [...this.now.values()].find(x => x.chats?.has(c.id)); if (!k) return; k.chats.delete(c.id); k.busy--; const ch = this.check(c); if (!ch?.places.length || !k.files) return; const run = async () => {
      const was = k.files; const now = await this.look(k, ch.places); const same = async (f, a, b) => { if (a.size !== b.size) return false; if (a.time === b.time) return true; if (!a.copy) return false; try { return (await fsp.readFile(path.join(this.dir, k.id, a.copy))).equals(await fsp.readFile(f)); } catch { return false; } };
      const out = []; const seen = f => ch.places.some(p => within(f, p.abs));
      for (const [f, a] of was) { if (!seen(f)) continue; const b = now.get(f); if (!b) out.push({ path: f, what: 'removed', was: a.copy || null, now: null }); else if (!await same(f, a, b)) out.push({ path: f, what: 'changed', was: a.copy || null, now: b.size + ':' + b.time }); }
      if (was.size < MANY) for (const [f, b] of now) if (!was.has(f)) out.push({ path: f, what: 'added', was: null, now: b.size + ':' + b.time });
      k.files = now; return out;
    };
    const l = await (k.line = (k.line || Promise.resolve()).catch(() => {}).then(run)); this.tidyUp(k).catch(() => {});
    if (l.length && this.hub.chats.includes(c)) { const root = c.copyOf ? c.cwd : this.hub.project(c.projectId).cwd; this.hub.put(c.id, { kind: 'blocked', store: k.id, files: l.slice(0, 200).map(f => ({ ...f, name: within(f.path, root) ? slash(path.relative(root, f.path)) : f.path })), more: Math.max(0, l.length - 200), back: l.every(f => f.what === 'added' || f.was) }); }
  }
  // Puts protected files back as they were before the answer. Files that came in new go to the recycle bin.
  async back(chatId, itemId, trash) {
    const it = this.hub.items(chatId).find(i => i.id === itemId && i.kind === 'blocked'); if (!it || it.done) throw new Error('This has already been dealt with.'); const dir = path.join(this.dir, path.basename(it.store));
    const state = async f => { try { const s = await fsp.stat(f); return s.size + ':' + s.mtimeMs; } catch { return null; } };
    for (const f of it.files) { if (await state(f.path) !== f.now) throw new Error(`${f.name} has been changed again since then. Nothing was put back.`); if (f.what !== 'added') { if (!f.was) throw new Error(`There is no copy of ${f.name} to put back.`); await fsp.access(path.join(dir, path.basename(f.was))).catch(() => { throw new Error(`The copy of ${f.name} is no longer there. Copies are kept for two weeks.`); }); } }
    for (const f of it.files) { if (f.what === 'added') await trash(f.path); else { await fsp.mkdir(path.dirname(f.path), { recursive: true }); await fsp.copyFile(path.join(dir, path.basename(f.was)), f.path); } }
    const k = this.now.get(it.store); if (k?.files) for (const f of it.files) { const s = await fsp.stat(f.path).catch(() => null); if (s) k.files.set(f.path, { size: s.size, time: s.mtimeMs, keep: true, copy: f.was }); else k.files.delete(f.path); }
    this.hub.put(chatId, { id: itemId, done: 'back' });
  }
  keep(chatId, itemId) { this.hub.put(chatId, { id: itemId, done: 'kept' }); }
  async tidyUp(k) { if (Date.now() - (k.tidied || 0) < 36e5) return; k.tidied = Date.now(); const dir = path.join(this.dir, k.id); const used = new Set([...k.files.values()].map(f => f.copy)); for (const n of await fsp.readdir(dir)) { if (used.has(n)) { await fsp.utimes(path.join(dir, n), new Date(), new Date()).catch(() => {}); continue; } const s = await fsp.stat(path.join(dir, n)).catch(() => null); if (s && Date.now() - Math.max(s.mtimeMs, s.birthtimeMs, s.ctimeMs) > KEEP) await fsp.unlink(path.join(dir, n)).catch(() => {}); } }
  forget(projectId) { for (const [id] of this.now) if (id === projectId || id.startsWith(projectId + '-')) this.now.delete(id); fs.rmSync(path.join(this.dir, path.basename(projectId)), { recursive: true, force: true }); }
}
module.exports = { Guard, Check, tidy, guide, say, segments, runs, within, real };
