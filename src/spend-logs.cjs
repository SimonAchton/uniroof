'use strict';
// Reads what a project had used before Uniroof counted it (see spend.cjs), from the logs that Claude Code and Codex keep on this computer. Runs as a thread of its own,
// in pieces and with pauses, because the logs can be many gigabytes. Only lines that can matter are looked at; nothing of the conversations is kept, only the totals.
const fs = require('node:fs'), path = require('node:path'); const { parentPort, workerData } = require('node:worker_threads');
const kinds = require('./kinds.cjs'), prices = require('./prices.cjs'); const { Rows, claudeTokens, dayOf } = require('./spend.cjs');
const PIECE = 4 << 20, LINE = 96 << 20, OLD = dayOf(Date.now() - 40 * 864e5); const rest = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const day = t => { const d = dayOf(t); return d < OLD ? d.slice(0, 7) : d; }; const same = p => path.resolve(String(p || '')).toLowerCase();

function* walk(dir) { let l; try { l = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; } for (const e of l) { const p = path.join(dir, e.name); if (e.isDirectory()) yield* walk(p); else if (e.name.endsWith('.jsonl')) yield p; } }
const stat = f => { try { const s = fs.statSync(f); return { f, size: s.size, time: s.mtimeMs }; } catch { return null; } };
function first(f) { let fd; try { fd = fs.openSync(f, 'r'); for (let n = 1 << 16; n <= 16 << 20; n *= 8) { const b = Buffer.alloc(n); const got = fs.readSync(fd, b, 0, n, 0); const i = b.subarray(0, got).indexOf(10); if (i >= 0 || got < n) return JSON.parse(b.toString('utf8', 0, i < 0 ? got : i)); } } catch { /* not one of these logs */ } finally { if (fd !== undefined) fs.closeSync(fd); } return null; }
// Every line in which one of the marks stands, as an object.
function* lines(f, marks, read) {
  let fd; try { fd = fs.openSync(f, 'r'); } catch { return; } const b = Buffer.alloc(PIECE); let left = [], size = 0;
  try { for (;;) {
    const got = fs.readSync(fd, b, 0, PIECE); if (!got) break; read(got); let at = 0;
    for (let i; (i = b.indexOf(10, at)) >= 0 && i < got; at = i + 1) { let l = b.subarray(at, i); if (size) { l = size < LINE ? Buffer.concat([...left, l]) : null; left = []; size = 0; } if (l && marks.some(m => l.indexOf(m) >= 0)) try { yield JSON.parse(l.toString('utf8')); } catch { /* half a line */ } }
    if (at < got) { size += got - at; if (size < LINE) left.push(Buffer.from(b.subarray(at, got))); else left = []; }
  } } finally { fs.closeSync(fd); }
}

function read({ own, others, cwd, since, kinds: list, homes }, tell) {
  const rs = kinds.rules(list), rows = new Rows(), theirs = new Set(others); const last = {}; const todo = [];
  const judge = (c, key, uses, s) => { const was = last[key] || last[c]; let k = kinds.kind(rs, uses, { last: was, begun: s.begun }); if (uses.length) s.begun = false; if (!kinds.PASSING.has(k) && k !== 'none') last[key] = k; if (s.restart) { s.restart = false; k = 'restart'; } return k; };
  // Claude: one folder for each folder it worked in, one file for each session, its helper agents beside it.
  const mine = path.resolve(cwd).replace(/[^a-zA-Z0-9]/g, '-').toLowerCase();
  for (const root of [homes.claude].flat()) for (const f of walk(root)) { const l = path.relative(root, f).split(path.sep); if (l.length < 2) continue; const s = l[1].replace(/\.jsonl$/, ''); const c = own[s] || (l[0].toLowerCase() === mine && !theirs.has(s) ? '-' : null); if (c) todo.push({ ...stat(f), c, sub: l.length > 2, read: claude }); }
  // GPT: one file for each conversation; helper agents name the one they belong to.
  const all = new Map(); for (const root of [homes.gpt].flat()) for (const f of walk(root)) { const m = first(f)?.payload; if (m?.id && !all.has(m.id)) all.set(m.id, { f, cwd: m.cwd, up: m.source?.subagent?.thread_spawn?.parent_thread_id }); }
  for (const [id, x] of all) { let top = id; for (let n = 0; n < 9 && !own[top] && all.get(top)?.up; n++) top = all.get(top).up; const c = own[top] || (same(all.get(top)?.cwd) === same(cwd) && !theirs.has(top) ? '-' : null); if (c) todo.push({ ...stat(x.f), c, sub: top !== id, read: gpt }); }
  const files = todo.filter(x => x.f && x.size).sort((a, b) => a.time - b.time); const size = files.reduce((n, x) => n + x.size, 0); const seen = new Set(); let done = 0, told = 0, breath = 0;
  const step = n => { done += n; breath += n; if (breath >= 32 << 20) { breath = 0; rest(25); } if (Date.now() - told > 1000) { told = Date.now(); tell({ done, all: size }); } }; tell({ done, all: size });
  for (const x of files) x.read(x); return { rows: rows.list, files: files.length };

  function claude(x) {
    const s = {}; let open = null; const key = x.sub ? x.f : x.c; if (!x.sub) s.begun = false;
    const end = () => { const o = open; open = null; if (!o || seen.has(o.id)) return; seen.add(o.id); const u = o.u, t = claudeTokens(u); if (!(o.at < since) || !t.some(Boolean)) return; rows.add({ d: day(o.at), c: x.c, k: judge(x.c, key, o.uses, s), a: 'claude', m: prices.model(o.model), b: prices.band(t[0] + t[1] + t[2] + t[3]), f: u.speed === 'fast' ? 1 : 0, u: u.inference_geo === 'us' ? 1 : 0, t, n: 1 }); };
    for (const j of lines(x.f, ['"type":"assistant"', '"compact_boundary"', ':"[Message from another chat]', ':"[Reply from another chat]'], step)) {
      if (j.type === 'system') { if (j.subtype === 'compact_boundary') { end(); s.restart = true; } continue; } if (j.type === 'user') { const c = j.message?.content; const t = typeof c === 'string' ? c : c?.[0]?.text; if (/^\[(Message|Reply) from another chat\]/.test(t || '')) { end(); s.begun = !x.sub; } continue; }
      const m = j.type === 'assistant' && j.message; if (!m?.usage || !m.id || m.model === '<synthetic>') continue; if (open?.id !== m.id) { end(); open = { id: m.id, model: m.model, at: Date.parse(j.timestamp), uses: [] }; }
      if (!open.u || (m.usage.output_tokens || 0) >= (open.u.output_tokens || 0)) open.u = m.usage; for (const b of Array.isArray(m.content) ? m.content : []) if (b.type === 'tool_use') open.uses.push({ name: b.name, input: b.input });
    } end();
  }
  function gpt(x) {
    const s = {}; let model = null, uses = [], was = null; const key = x.sub ? x.f : x.c; const NAMES = ['input_tokens', 'cached_input_tokens', 'cache_write_input_tokens', 'output_tokens'];
    for (const j of lines(x.f, ['"type":"turn_context"', '"type":"token_count"', '_call"', '"type":"compacted"'], step)) {
      const p = j.payload || {}; if (j.type === 'turn_context') { model = p.model || model; continue; } if (j.type === 'compacted') { s.restart = true; continue; }
      if (j.type === 'response_item') { if (/_call$/.test(p.type)) uses.push(called(p)); continue; } const i = p.type === 'token_count' && p.info; if (!i?.total_token_usage) continue;
      const now = i.total_token_usage; const mark = NAMES.map(n => now[n] || 0).join('|'); if (was && mark === was.mark) continue; const d = NAMES.map((n, k) => was ? (now[n] || 0) - was.t[k] : i.last_token_usage?.[n] || 0); was = { mark, t: NAMES.map(n => now[n] || 0) }; const l = uses; uses = []; if (seen.has(mark)) continue; seen.add(mark); // a branch begins with what the other one had
      const [all, cached, wrote, out] = d.some(v => v < 0) ? NAMES.map(n => i.last_token_usage?.[n] || 0) : d; const t = [Math.max(0, all - cached - wrote), cached, wrote, 0, out]; const at = Date.parse(j.timestamp); if (!(at < since) || !t.some(Boolean)) continue;
      rows.add({ d: day(at), c: x.c, k: judge(x.c, key, l, s), a: 'gpt', m: prices.model(model), b: prices.band(i.last_token_usage?.input_tokens || 0), f: 0, u: 0, t, n: 1 });
    }
  }
}
// What GPT called, under the names the rules know. "exec" holds a small program that calls the tools; what it touches stands in its text.
function called(p) {
  let i = {}; try { i = typeof p.arguments === 'string' ? JSON.parse(p.arguments) : {}; } catch { /* free text */ } const text = typeof p.input === 'string' ? p.input : ''; const name = p.name || p.type;
  if (name === 'exec' && text) { const tool = text.match(/tools\.(mcp__\w+|apply_patch|view_image|web__run|update_plan|spawn_agent)/)?.[1]; if (tool === 'apply_patch') return patch(text); if (tool === 'view_image') return { name: 'imageView' }; if (tool?.startsWith('mcp__')) return { name: tool, input: { text } }; return tool === 'web__run' ? { name: 'webSearch' } : tool === 'update_plan' ? { name: tool } : tool === 'spawn_agent' ? { name: 'spawnAgent' } : { name: 'exec', input: { text } }; }
  if (name === 'apply_patch') return patch(text || i.input || ''); if (/^(shell|exec_command|shell_command|local_shell_call|unified_exec)$/.test(name)) return { name: 'exec', input: i.command || i.cmd ? i : p.action || {} }; if (name === 'view_image') return { name: 'imageView' }; if (p.type === 'web_search_call') return { name: 'webSearch' }; return { name: p.namespace && !name.startsWith('mcp__') ? p.namespace + name : name, input: i };
}
function patch(text) { const changes = []; for (const b of text.split(/^(?=\*\*\* (?:Add|Update|Delete) File: )|(?=\*\*\* (?:Add|Update|Delete) File: )/m)) { const m = b.match(/^\*\*\* (?:Add|Update|Delete) File: ([^\n\\]+(?:\\(?!n)[^\n\\]+)*)/); if (m) changes.push({ path: m[1].trim(), diff: b }); } return { name: 'fileChange', input: { changes } }; }
module.exports = { read, called };
if (parentPort && workerData?.own) parentPort.postMessage(read(workerData, m => parentPort.postMessage(m)));
