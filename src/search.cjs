'use strict';
// Full-text search through the chats kept here and through the earlier Claude Code and Codex chats.
// The earlier chats fill tens of gigabytes, nearly all tool output, so a small index keeps only what the user and the AI said.
// It is built once in the background and after that only re-reads chat files that changed.
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const readline = require('node:readline');

function snippet(text, q) {
  const t = text.replace(/\s+/g, ' '); const at = t.toLowerCase().indexOf(q); if (at < 0) return null;
  const from = Math.max(0, at - 50); return (from ? '…' : '') + t.slice(from, at + q.length + 70).trim() + (at + q.length + 70 < t.length ? '…' : '');
}
const said = o => { // one line of a Claude Code or Codex chat file: the text the user or the AI wrote, if any
  if (o.type === 'user' || o.type === 'assistant') { const c = o.message?.content; return typeof c === 'string' ? c : Array.isArray(c) ? c.filter(x => x.type === 'text').map(x => x.text).join('\n') : ''; }
  const p = o.payload; return o.type === 'response_item' && p?.type === 'message' ? (p.content || []).filter(x => /text/.test(x.type)).map(x => x.text).join('\n') : '';
};
const noise = t => /^<(environment_context|user_instructions|permissions|command-|local-command|system-reminder)/.test(t.trim());
async function walk(dir, out, depth = 0) {
  if (depth > 5) return; for (const e of await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const p = path.join(dir, e.name); if (e.isDirectory()) { if (e.name !== 'subagents') await walk(p, out, depth + 1); } else if (e.name.endsWith('.jsonl')) out.push(p);
  }
}
class Index {
  constructor(dir, home = os.homedir()) { this.dir = dir; this.home = home; fs.mkdirSync(dir, { recursive: true }); try { this.map = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')); } catch { this.map = {}; } this.done = 0; this.total = 0; }
  save() { fs.writeFileSync(path.join(this.dir, 'index.json'), JSON.stringify(this.map)); }
  async files() {
    const h = this.home; const out = [];
    for (const [d, provider] of [[path.join(h, '.claude', 'projects'), 'claude'], [path.join(h, '.codex', 'sessions'), 'gpt'], [path.join(h, '.codex', 'archived_sessions'), 'gpt']]) { const l = []; await walk(d, l); out.push(...l.map(f => ({ f, provider }))); }
    return out;
  }
  async read({ f, provider }) {
    const parts = []; let title = '', cwd = '', id = provider === 'gpt' ? path.basename(f, '.jsonl').slice(-36) : path.basename(f, '.jsonl');
    for await (const line of readline.createInterface({ input: fs.createReadStream(f), crlfDelay: Infinity })) {
      if (line.length > 2e6 || !/"(user|assistant|response_item|session_meta|summary)"/.test(line.slice(0, 400) + line.slice(-400))) continue;
      let o; try { o = JSON.parse(line); } catch { continue; }
      if (o.type === 'session_meta') { cwd ||= o.payload?.cwd || ''; id = o.payload?.id || id; continue; } if (o.type === 'summary' && o.summary) { title = o.summary; continue; }
      cwd ||= o.cwd || ''; const t = said(o); if (!t || noise(t)) continue; if (!title && (o.type === 'user' || o.payload?.role === 'user')) title = t.replace(/\s+/g, ' ').slice(0, 80); parts.push(t);
    }
    return { id, title: title || 'Untitled', cwd, text: parts.join('\n\n') };
  }
  update() { // reads only new or changed chat files; safe to call often
    return this.running ||= (async () => {
      const files = await this.files(); this.total = files.length; this.done = 0; const seen = new Set(); let since = 0;
      for (const x of files) {
        seen.add(x.f); const st = await fs.promises.stat(x.f).catch(() => null); const m = this.map[x.f]; this.done++; if (!st) continue;
        if (m && m.size === st.size && m.t === st.mtimeMs) continue;
        try { const r = await this.read(x); const name = x.provider + '-' + r.id + '.txt'; await fs.promises.writeFile(path.join(this.dir, name), r.text); this.map[x.f] = { size: st.size, t: st.mtimeMs, provider: x.provider, id: r.id, title: r.title, cwd: r.cwd, name }; } catch { /* a file being written right now */ }
        if (++since % 50 === 0) this.save();
      }
      for (const f of Object.keys(this.map)) if (!seen.has(f)) { fs.rmSync(path.join(this.dir, this.map[f].name), { force: true }); delete this.map[f]; }
      this.save();
    })().finally(() => { this.running = null; });
  }
  async find(q, skip, limit = 80) {
    const work = this.update(); await Promise.race([work, new Promise(r => setTimeout(r, 1500))]); // while the first index is still being built, search what is ready
    const l = Object.values(this.map).filter(m => !skip.has(m.id)).sort((a, b) => b.t - a.t); const found = [];
    for (let i = 0; i < l.length && found.length < limit; i += 16) {
      await Promise.all(l.slice(i, i + 16).map(async m => { const t = await fs.promises.readFile(path.join(this.dir, m.name), 'utf8').catch(() => ''); const s = (m.title.toLowerCase().includes(q) ? m.title : null) || snippet(t, q); if (s) found.push({ provider: m.provider, id: m.id, title: m.title, cwd: m.cwd, updatedAt: m.t, snippet: s }); }));
    }
    found.sort((a, b) => b.updatedAt - a.updatedAt); return { found, building: !!this.running && this.done < this.total, done: this.done, total: this.total };
  }
}
async function look(file, q) { // our own chats are small: read them straight
  const raw = await fs.promises.readFile(file, 'utf8').catch(() => ''); const stored = JSON.stringify(q).slice(1, -1); if (!raw.toLowerCase().includes(stored)) return null; // quotes and backslashes are escaped in the file
  for (const line of raw.split('\n')) { if (!line.toLowerCase().includes(stored)) continue; try { const i = JSON.parse(line); for (const t of [i.text, i.title, i.output, i.detail]) { const s = typeof t === 'string' && snippet(t, q); if (s) return s; } } catch { /* cut-off line */ } }
  return null;
}
async function search(hub, index, q, where) { // where: 'chats' (the ones kept here) or 'earlier'
  q = String(q || '').trim().toLowerCase(); if (q.length < 3) return { chats: [], earlier: [] };
  if (where === 'earlier') { const used = new Set(hub.chats.flatMap(c => [c.session, ...Object.values(c.parked || {}).map(p => p.session)]).filter(Boolean)); const r = await index.find(q, used); return { chats: [], earlier: r.found, building: r.building, done: r.done, total: r.total }; }
  const chats = []; await Promise.all(hub.chats.map(async c => { const s = await look(hub.store.itemsFile(c.id), q); if (s) chats.push({ id: c.id, snippet: s }); }));
  return { chats, earlier: [] };
}
module.exports = { search, snippet, Index };
