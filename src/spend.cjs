'use strict';
// What the chats use, counted from the answers as they come in: raw tokens per day, chat, kind of work (kinds.cjs) and model. No question to an AI is made for it.
// Kept in <data>/usage: one file a month with a line per step, so that a crash loses nothing; at a start the lines of a file are added up. What it would cost is worked
// out when it is shown (prices.cjs). Counting never stops a chat: an error here is only written to the log.
// Row: { d: day (or month, once it is old), p: project, c: chat, k: kind, a: claude or gpt, m: model, b: size of the request, f: fast, u: only in the US, t: tokens, n: steps }
const fs = require('node:fs'), path = require('node:path'); const { Worker } = require('node:worker_threads');
const kinds = require('./kinds.cjs'), prices = require('./prices.cjs'); const { half } = require('./store.cjs');
const WEIGHT = [1, .1, 1.25, 2, 5]; // input, read from cache, written for a short and a long time, output: about how much each counts, for models whose price is not known
const DAY = 864e5, FOLD = 20000; const pad = n => String(n).padStart(2, '0'); const dayOf = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const num = n => Number.isFinite(n) && n > 0 ? Math.round(n) : 0; const zero = () => [0, 0, 0, 0, 0]; const plus = (a, b) => { for (let i = 0; i < 5; i++) a[i] += b[i]; return a; }; const some = t => t.some(Boolean); const sum = t => t.reduce((a, b) => a + b, 0); const weigh = t => t.reduce((s, n, i) => s + n * WEIGHT[i], 0);
const keyOf = r => [r.d, r.c, r.k, r.a, r.m, r.b || 0, r.f || 0, r.u || 0].join('|');
const sound = r => !!r && ['d', 'c', 'k', 'a', 'm'].every(k => typeof r[k] === 'string' && r[k].length < 100) && Array.isArray(r.t) && r.t.length === 5 && r.t.every(n => Number.isFinite(n) && n >= 0);
const write = (f, s) => { fs.writeFileSync(f + '.tmp', s); fs.renameSync(f + '.tmp', f); }; const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
class Rows { // adds up what has the same key
  constructor(l = []) { this.map = new Map(); for (const r of l) this.add(r); }
  add(r) { const k = keyOf(r); const h = this.map.get(k); if (h) { plus(h.t, r.t); h.n += r.n || 0; } else this.map.set(k, { ...r, t: [...r.t], n: r.n || 0 }); }
  get list() { return [...this.map.values()]; }
}
function claudeTokens(u) { const w = num(u.cache_creation_input_tokens), long = Math.min(w, num(u.cache_creation?.ephemeral_1h_input_tokens)); return [num(u.input_tokens), num(u.cache_read_input_tokens), w - long, long, num(u.output_tokens)]; }
function gptTokens(u) { const read = num(u.cachedInputTokens), w = num(u.cacheWriteInputTokens); return [num(num(u.inputTokens) - read - w), read, w, 0, num(u.outputTokens)]; } // their input holds the other two

class Spend {
  constructor(hub, dir) {
    this.hub = hub; this.dir = path.join(dir, 'usage'); this.has = new Set(); this.projects = new Map(); this.lines = 0; this.ready = new Map(); this.runs = new Map(); this.begun = new Set();
    this.state = { since: Date.now(), last: {}, seen: {}, gone: {}, ...read(path.join(this.dir, 'state.json')) }; this.safe(() => { fs.mkdirSync(this.dir, { recursive: true }); this.load(); }); this.save(); // no trouble with these files (a full disk) keeps the app from starting
    hub.on('closed', id => { if (!hub.chats.some(c => c.id === id)) return this.forget(id); const c = hub.chats.find(c => c.id === id); if (c && this.has.has(id)) { this.state.gone[id] = { title: c.title, ...(c.kind ? { kind: c.kind } : {}) }; } delete this.state.last[id]; delete this.state.seen[id]; this.save(); });
  }
  // --- keeping it ----------------------------------------------------------------------------------------------
  load() {
    const recent = dayOf(Date.now() - 40 * DAY).slice(0, 7);
    for (const n of fs.readdirSync(this.dir).filter(n => /^\d{4}-\d\d\.jsonl$/.test(n)).sort()) {
      const f = path.join(this.dir, n); const l = []; let lines = 0; for (const s of fs.readFileSync(f, 'utf8').split('\n')) { if (!s) continue; lines++; try { const r = JSON.parse(s); if (sound(r)) l.push(r); } catch { /* cut off by a crash */ } }
      if (n.slice(0, 7) < recent) for (const r of l) r.d = r.d.slice(0, 7); for (const r of l) this.keep(r); this.safe(() => this.fold(f, l, lines));
    }
  }
  fold(f, l, lines) { const by = new Map(); for (const r of l) { const p = r.p || ''; if (!by.has(p)) by.set(p, new Rows()); by.get(p).add(r); } const out = [...by.values()].flatMap(r => r.list); if (lines > out.length + 500 || lines > out.length * 2) write(f, out.map(r => JSON.stringify(r) + '\n').join('')); }
  keep(r) { const p = r.p || ''; if (!this.projects.has(p)) this.projects.set(p, new Rows()); this.projects.get(p).add(r); this.has.add(r.c); }
  save() { clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), 1500); this.timer.unref?.(); }
  flush() { clearTimeout(this.timer); try { write(path.join(this.dir, 'state.json'), JSON.stringify(this.state)); } catch (e) { console.error('usage', e.message); } }
  add(chat, o) {
    if (!some(o.t)) return; const p = chat.projectId || this.hub.madeBy?.(chat) || ''; const r = { d: dayOf(Date.now()), p, c: chat.id, k: o.k, a: o.a, m: prices.model(o.m), ...(o.b ? { b: o.b } : {}), ...(o.f ? { f: 1 } : {}), ...(o.u ? { u: 1 } : {}), t: o.t, n: o.n ?? 1 };
    const f = path.join(this.dir, r.d.slice(0, 7) + '.jsonl'); fs.appendFileSync(f, (!this.begun.has(f) && half(f) ? '\n' : '') + JSON.stringify(r) + '\n'); this.begun.add(f); this.keep(r); if (p) this.tell(p);
    if (++this.lines >= FOLD) { this.lines = 0; const l = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean); this.fold(f, l.map(s => { try { return JSON.parse(s); } catch { return null; } }).filter(sound), l.length); }
  }
  tell(p) { (this.told ||= new Set()).add(p); this.soon ||= setTimeout(() => { this.soon = null; const l = [...this.told]; this.told.clear(); for (const project of l) this.hub.emit('event', { type: 'spend', project }); }, 3000); this.soon.unref?.(); }
  safe(what) { try { what(); } catch (e) { if (!this.grumbled) console.error('usage', e.stack); this.grumbled = true; } }

  // --- one step of an AI ---------------------------------------------------------------------------------------
  rules(chat) { const p = chat.projectId && this.hub.projects.find(p => p.id === chat.projectId); const own = p?.kinds || null; const k = own || 'usual'; if (!this.ready.has(k)) { if (this.ready.size > 50) this.ready.clear(); this.ready.set(k, kinds.rules(own)); } return this.ready.get(k); }
  // s: what is known of this answer. sub: the helper agent it was, if any. Returns the kind.
  judge(chat, s, uses, sub) {
    const turn = this.hub.state(chat.id).turn; if (s.turn !== turn) { s.turn = turn; s.used = false; } const last = sub ? s.subs.get(sub) || this.state.last[chat.id] : this.state.last[chat.id];
    const k = kinds.kind(this.rules(chat), uses, { last, begun: !sub && !s.used && turn?.job?.item?.kind === 'peer' }); if (!sub && uses.length) s.used = true;
    if (!kinds.PASSING.has(k) && k !== 'none') { if (sub) s.subs.set(sub, k); else if (last !== k) { this.state.last[chat.id] = k; this.save(); } } if (sub || !s.restart) return k; s.restart = false; return 'restart'; // reading everything in again is what this step cost
  }

  // --- Claude: every message its program sends -------------------------------------------------------------------
  // Each part of an answer comes with the numbers the answer began with; the final ones of the chat itself come at its end. Of helper agents they do not come at all:
  // the result at the end says what the whole session has used, and what is more than was counted is theirs.
  claude(chat, run, m) { this.safe(() => {
    const s = run.spend ||= { main: null, open: new Map(), subs: new Map(), steps: [], counted: {}, prev: chat.session || chat.forkFrom ? undefined : {}, kept: this.state.seen[chat.id]?.busy ? null : this.state.seen[chat.id], turn: null }; const sub = m.parent_tool_use_id || null;
    if (m.type === 'system') { if (m.subtype === 'compact_boundary' && !sub) s.restart = s.short = true; return; }
    if (m.type === 'stream_event' && !sub) { const e = m.event; if (e.type === 'message_start') { this.end(chat, s, s.main); s.main = { id: e.message.id, model: e.message.model, u: { ...e.message.usage }, uses: [] }; } else if (e.type === 'message_delta' && s.main && e.usage) { for (const k of ['input_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens', 'output_tokens']) if (e.usage[k] >= 0) s.main.u[k] = e.usage[k]; } else if (e.type === 'message_stop') { this.end(chat, s, s.main); s.done = s.main?.id; s.main = null; } return; }
    if (m.type === 'assistant') {
      const { id, model, usage, content } = m.message; if (!usage || model === '<synthetic>') return; let x = sub ? s.open.get(sub) : s.main; if (!sub && id === s.done) return; if (!x || x.id !== id) { this.end(chat, s, x); x = { id, model, u: { ...usage }, uses: [], sub }; if (sub) s.open.set(sub, x); else s.main = x; }
      for (const b of content || []) if (b.type === 'tool_use') x.uses.push({ name: b.name, input: b.input }); return;
    }
    if (m.type === 'result') this.result(chat, s, m);
  }); }
  over(chat, run) { const s = run.spend; if (s) this.safe(() => { this.end(chat, s, s.main); for (const x of s.open.values()) this.end(chat, s, x); }); } // its program ended
  end(chat, s, x) {
    if (!x || x.over) return; x.over = true; const t = claudeTokens(x.u); if (!some(t)) return; if (!this.state.seen[chat.id]?.busy) { this.state.seen[chat.id] = { ...this.state.seen[chat.id], busy: true }; this.save(); }
    const b = prices.band(t[0] + t[1] + t[2] + t[3]), f = x.u.speed === 'fast' ? 1 : 0, u = x.u.inference_geo === 'us' ? 1 : 0; const k = this.judge(chat, s, x.uses, x.sub); const m = prices.model(x.model); this.add(chat, { k, a: 'claude', m, b, f, u, t }); plus(s.counted[m] ||= zero(), t); if (x.sub) s.steps.push({ k, m, b, f, u });
  }
  result(chat, s, m) {
    this.end(chat, s, s.main); s.main = null; for (const x of s.open.values()) this.end(chat, s, x); s.open.clear(); const now = {};
    for (const [n, v] of Object.entries(m.modelUsage || {})) { const w5 = v.cacheCreationEphemeral5mInputTokens, w1 = v.cacheCreationEphemeral1hInputTokens; const all = num(v.cacheCreationInputTokens), long = Math.min(all, num(w1)); plus(now[prices.model(v.canonicalModel || n)] ||= zero(), [num(v.inputTokens), num(v.cacheReadInputTokens), w5 === undefined && w1 === undefined ? all : all - long, long, num(v.outputTokens)]); }
    const first = s.prev === undefined; const prev = first ? s.kept?.s === m.session_id && s.kept.t : s.prev; const over = Object.entries(now).map(([n, t]) => [n, t.map((v, i) => v - (prev && prev[n]?.[i] || 0))]); // without the numbers of before (a crash, a branch) the first result says nothing new
    if (prev && !over.some(([, d]) => d.some(v => v < 0)) && (!first || s.steps.length || s.short)) for (const [n, d] of over) {
      const rest = d.map((v, i) => Math.max(0, v - (s.counted[n]?.[i] || 0))); if (!some(rest)) continue; const same = s.steps.filter(x => x.m === n), who = same.length ? same : s.steps;
      if (!who.length) { this.add(chat, { k: s.short ? 'restart' : this.state.last[chat.id] || 'none', a: 'claude', m: n, t: rest, n: 0 }); continue; } const by = new Map(); for (const x of who) { const k = JSON.stringify([x.k, same.length ? x.b : 0, x.f, x.u]); by.set(k, (by.get(k) || 0) + 1); }
      let left = [...rest], count = who.length; for (const [k, c] of by) { const [kind, b, f, u] = JSON.parse(k); const t = left.map(v => Math.round(v * c / count)); left = left.map((v, i) => v - t[i]); count -= c; this.add(chat, { k: kind, a: 'claude', m: n, b, f, u, t, n: 0 }); }
    }
    if (Object.keys(now).length) { s.prev = now; this.state.seen[chat.id] = { s: m.session_id, t: now }; this.save(); } s.counted = {}; s.steps = []; s.subs.clear(); s.short = false;
  }

  // --- GPT: thread is what codex.cjs keeps for a chat, or for a helper agent of it ---------------------------------
  gptItem(thread, it) { this.safe(() => {
    const s = thread.spend ||= { subs: new Map(), items: new Map() }; if (it.type === 'contextCompaction') { s.restart = true; return; }
    const u = it.type === 'mcpToolCall' ? { name: `mcp__${it.server}__${it.tool}`, input: it.arguments } : it.type === 'collabAgentToolCall' ? { name: 'spawnAgent' } : ['commandExecution', 'fileChange', 'webSearch', 'imageView', 'imageGeneration'].includes(it.type) ? { name: it.type, input: it } : null; if (u) s.items.set(it.id, u);
  }); }
  gpt(chat, thread, usage, { sub, model, idle } = {}) { this.safe(() => {
    const s = thread.spend ||= { subs: new Map(), items: new Map() }; const was = s.total; const now = usage.total; s.total = now; if (idle) return; // what a conversation had used before it was opened again
    const d = {}; for (const k of ['inputTokens', 'cachedInputTokens', 'cacheWriteInputTokens', 'outputTokens']) d[k] = was ? (now[k] || 0) - (was[k] || 0) : usage.last[k] || 0; const t = gptTokens(Object.values(d).some(v => v < 0) ? usage.last : d); const uses = [...s.items.values()]; s.items.clear(); if (!some(t)) return;
    this.add(chat, { k: this.judge(chat, s, uses, sub), a: 'gpt', m: model, b: prices.band(num(usage.last.inputTokens)), t });
  }); }

  // --- what was used before this was counted: read from the logs, only when the user asks ---------------------------
  file(what, pid) { return path.join(this.dir, `${what}-${String(pid).replace(/[^\w-]/g, '')}.json`); }
  extra(what, pid) { const k = `${what} ${pid}`; const c = this.cache ||= new Map(); if (!c.has(k)) c.set(k, read(this.file(what, pid))); return c.get(k); }
  put(what, pid, v) { write(this.file(what, pid), JSON.stringify(v)); (this.cache ||= new Map()).set(`${what} ${pid}`, v); this.tell(pid); }
  earlier(pid, homes) {
    if (this.runs.has(pid)) return; const p = this.hub.project(pid); const own = {}, others = []; for (const c of this.hub.chats) { const l = [c.session, c.forkFrom, ...Object.values(c.parked || {}).map(x => x.session)].filter(Boolean); if (c.projectId === pid || !c.projectId && this.hub.madeBy?.(c) === pid) for (const s of l) own[s] ||= c.id; else others.push(...l); }
    const home = require('node:os').homedir(); const w = new Worker(path.join(__dirname, 'spend-logs.cjs'), { workerData: { own, others: others.filter(s => !own[s]), cwd: p.cwd, since: this.state.since, kinds: p.kinds || null, homes: homes || { claude: path.join(home, '.claude', 'projects'), gpt: [path.join(home, '.codex', 'sessions'), path.join(home, '.codex', 'archived_sessions')] } } });
    const run = { w, done: 0, all: 0 }; this.runs.set(pid, run); const end = error => { if (this.runs.get(pid) !== run) return; this.runs.delete(pid); if (error) this.failed = { ...this.failed, [pid]: error }; this.tell(pid); };
    w.on('message', m => { if (m.rows) { if (this.hub.projects.some(x => x.id === pid)) { if (this.failed) delete this.failed[pid]; this.put('earlier', pid, { at: Date.now(), rows: m.rows.filter(sound), files: m.files }); } end(); } else { Object.assign(run, m); this.tell(pid); } }); w.on('error', e => end(e.message)); w.on('exit', c => end(c ? 'It was stopped.' : null)); this.tell(pid);
  }
  stop(pid) { const r = this.runs.get(pid); if (r) { this.runs.delete(pid); r.w.terminate(); this.tell(pid); } }
  forget(pid) { this.stop(pid); for (const w of ['earlier', 'away']) { fs.rmSync(this.file(w, pid), { force: true }); this.cache?.delete(`${w} ${pid}`); } }

  setKinds(pid, l) { const p = this.hub.project(pid); const next = kinds.tidy(l); if (JSON.stringify(next) === JSON.stringify(p.kinds || null)) return p; if (next) p.kinds = next; else delete p.kinds; this.tell(pid); return this.hub.saveProject(p); } // counts from now on
  setKind(id, k) { // one chat always counts as this, also what it did before
    const c = this.hub.chat(id); const p = this.hub.projects.find(p => p.id === (c.projectId || this.hub.madeBy?.(c))); if (k && ![...(p?.kinds || kinds.USUAL), { id: 'none' }].some(x => x.id === k)) throw new Error('There is no such kind of work.'); if (k) c.kind = k; else delete c.kind; this.hub.changed(c); if (p) this.tell(p.id);
  }

  // --- showing it ----------------------------------------------------------------------------------------------
  title(c) { return this.hub.chats.find(x => x.id === c)?.title || this.state.gone[c]?.title || (c === '-' ? 'Other chats in this folder' : 'A deleted chat'); }
  here(pid) { const l = [...(this.projects.get(pid)?.list || []), ...(this.extra('earlier', pid)?.rows || [])]; return l.map(r => { const k = this.hub.chats.find(c => c.id === r.c)?.kind || this.state.gone[r.c]?.kind; return k && r.k !== k ? { ...r, k } : r; }); }
  // For the other computers of a project: totals only, day by day for the last week, everything before in one.
  totals(pid) {
    const from = dayOf(Date.now() - 6 * DAY); const rows = new Rows(this.here(pid).map(({ p, ...r }) => r.d >= from ? r : { ...r, d: '' })).list; const run = this.runs.get(pid); const names = Object.fromEntries((this.hub.projects.find(p => p.id === pid)?.kinds || []).map(k => [k.id, k.name]));
    return { rows, titles: Object.fromEntries([...new Set(rows.map(r => r.c))].map(c => [c, this.title(c)])), names, since: this.state.since, earlier: { at: this.extra('earlier', pid)?.at || 0, ...(run ? { done: run.done, all: run.all } : {}) } };
  }
  heard(pid, id, v) { // what another computer said; the last word stays for when it is off
    const all = { ...this.extra('away', pid) }; if (!v || !Array.isArray(v.rows)) { if (all[id]?.old || !v?.old) return; all[id] = { rows: [], titles: {}, names: {}, ...all[id], old: true }; } else { const text = o => Object.fromEntries(Object.entries(o || {}).slice(0, 5000).map(([k, t]) => [String(k).slice(0, 60), String(t).slice(0, 200)]));
      all[id] = { at: Date.now(), rows: v.rows.slice(0, 50000).filter(sound).map(r => ({ d: r.d, c: r.c, k: r.k, a: r.a === 'gpt' ? 'gpt' : 'claude', m: prices.model(r.m), b: num(r.b), f: r.f ? 1 : 0, u: r.u ? 1 : 0, t: r.t, n: num(r.n) })), titles: text(v.titles), names: text(v.names), since: num(v.since), earlier: { at: num(v.earlier?.at), ...(v.earlier?.all ? { done: num(v.earlier.done), all: num(v.earlier.all) } : {}) } }; } this.put('away', pid, all);
  }
  drop(pid, id) { const all = this.extra('away', pid); if (all?.[id]) { const { [id]: _, ...rest } = all; this.put('away', pid, rest); } }
  // days: 1 is today, 7 the last seven, 0 everything.
  view(pid, days, places = []) {
    const p = this.hub.project(pid); const from = days ? dayOf(Date.now() - (days - 1) * DAY) : ''; const names = { ...kinds.NAMES, ...Object.fromEntries((p.kinds || []).map(k => [k.id, k.name])) }; const away = this.extra('away', pid) || {}; const ais = {};
    const take = (rows, where, title, own = {}) => { for (const r of rows) {
      if (r.d < from) continue; const a = ais[r.a] ||= { ai: r.a, t: zero(), n: 0, cost: 0, models: new Map(), kinds: new Map(), unknown: new Set() }; const cost = prices.cost(r.m, r.t, r), w = weigh(r.t); plus(a.t, r.t); a.n += r.n; if (cost === null) a.unknown.add(r.m); else a.cost += cost;
      const into = (map, k, x) => { let h = map.get(k); if (!h) map.set(k, h = { ...x, t: zero(), n: 0, cost: 0, weight: 0, open: 0 }); plus(h.t, r.t); h.n += r.n; h.weight += w; if (cost === null) h.open += sum(r.t); else h.cost += cost; return h; };
      into(a.models, r.m + (r.f ? ' fast' : ''), { model: r.m, fast: !!r.f }); const k = names[r.k] ? r.k : own[r.k] ? `${where} ${r.k}` : 'none'; const g = into(a.kinds, k, { id: k, name: names[r.k] || own[r.k] || names.none, chats: new Map() }); into(g.chats, `${where} ${r.c}`, { id: where ? null : this.hub.chats.some(c => c.id === r.c) ? r.c : null, title: title(r.c), where });
    } };
    take(this.here(pid), '', c => this.title(c)); for (const x of places) if (away[x.id]) take(away[x.id].rows, x.name, c => away[x.id].titles[c] || 'A chat', away[x.id].names);
    const out = Object.values(ais).sort((a, b) => a.ai < b.ai ? -1 : 1).map(a => { const by = a.unknown.size ? 'weight' : 'cost'; const total = Math.max([...a.kinds.values()].reduce((s, k) => s + k[by], 0), 1e-9); const tidy = l => [...l].map(x => ({ ...x, total: sum(x.t), share: x[by] / total })).sort((x, y) => y.share - x.share);
      return { ai: a.ai, t: a.t, total: sum(a.t), n: a.n, cost: a.cost, by, unknown: [...a.unknown], models: tidy(a.models.values()), kinds: tidy(a.kinds.values()).map(k => ({ ...k, chats: tidy(k.chats.values()).slice(0, 12), all: k.chats.size })) }; });
    const run = this.runs.get(pid); return { days, ais: out, cost: out.reduce((s, a) => s + a.cost, 0), unknown: out.flatMap(a => a.unknown), prices: { date: prices.DATE, pages: prices.PAGES }, since: this.state.since, kinds: p.kinds || kinds.USUAL, own: !!p.kinds, earlier: { at: this.extra('earlier', pid)?.at || 0, error: this.failed?.[pid], ...(run ? { done: run.done, all: run.all, running: true } : {}) },
      places: places.map(x => ({ id: x.id, name: x.name, online: x.online, at: away[x.id]?.at || 0, old: !!away[x.id]?.old, earlier: away[x.id]?.earlier || {} })) };
  }
}
module.exports = { Spend, Rows, claudeTokens, dayOf, sound };
