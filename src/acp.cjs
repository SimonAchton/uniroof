'use strict';
// Chats with any coding agent that speaks the Agent Client Protocol (agentclientprotocol.com): newline-delimited JSON-RPC 2.0 over the
// agent's stdin and stdout. One program per agent; each chat is one ACP session in it. The agent keeps its own tools, files and sign-in.
const fs = require('node:fs'); const path = require('node:path'); const readline = require('node:readline'); const { spawn } = require('node:child_process');
const { cleanEnv, attached } = require('./env.cjs'); const { instructions } = require('./peer-tools.cjs'); const { locate } = require('./agents.cjs');
const pictures = require('./pictures.cjs'); const IMAGE = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const cap = (s, n = 20000) => s && s.length > n ? s.slice(0, n) + '\n… (shortened)' : s || '';
const coded = (msg, code) => Object.assign(new Error(msg), { code });
const STATUS = { pending: 'running', in_progress: 'running', completed: 'done', failed: 'failed' };
// Uniroof's modes, matched to the agent's own modes by name (Gemini: default, autoEdit, yolo, plan).
const MODES = { plan: /plan/i, full: /yolo|bypass|full|dangerous|auto(?!.?(edit|review))/i, edit: /edit|accept/i, ask: /default|ask|normal|manual|^approve$/i, auto: /smart.?approv|auto.?review/i };
const text = c => c?.type === 'text' ? c.text : c?.type === 'resource' ? c.resource?.text || '' : '';

class Acp {
  constructor(hub, peer, def, remember) { this.hub = hub; this.peer = peer; this.def = def; this.remember = remember || (() => {}); this.name = def.name; this.seq = 0; this.waiting = new Map(); this.sessions = new Map(); this.usage = null; this.known = def.models || []; }
  accountFor() { return 'main'; }
  start() { return this.ready ||= this.boot().catch(e => { this.ready = null; throw e; }); }
  async boot() {
    const exe = locate(this.def.cmd); if (!exe) throw coded(`${this.name} is not installed on this computer. ${this.def.install || ''}`.trim(), 'missing-' + this.def.id);
    const shell = /\.(cmd|bat)$/i.test(exe); // npm installs a .cmd on Windows, which only a shell can start
    const p = this.proc = spawn(shell ? `"${exe}"` : exe, this.def.args || [], { cwd: require('node:os').homedir(), env: cleanEnv(), windowsHide: true, shell, stdio: ['pipe', 'pipe', 'pipe'] });
    p.stderr.on('data', d => { this.stderr = ((this.stderr || '') + d).slice(-2000); }); p.stdin.on('error', () => {});
    p.on('error', () => this.down(p)); p.on('exit', () => this.down(p));
    readline.createInterface({ input: p.stdout }).on('line', l => { let m; try { m = JSON.parse(l); } catch { return; } this.incoming(m); });
    const r = await this.raw('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: 'uniroof', title: 'Uniroof', version: '0.1.0' } }, 60000);
    this.caps = r.agentCapabilities || {}; this.auth = r.authMethods || []; this.info = r.agentInfo || {};
  }
  down(p) {
    if (this.proc !== p) return; this.proc = null; this.ready = null;
    const e = new Error(`${this.name} closed.${this.stderr ? ' It said: ' + this.stderr.trim().split('\n').slice(-3).join(' ') : ''} Send your message again to restart it.`);
    for (const w of this.waiting.values()) w.reject(e); this.waiting.clear(); this.sessions.clear();
  }
  write(m) { this.proc?.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n'); }
  raw(method, params, wait) {
    return new Promise((resolve, reject) => {
      if (!this.proc) { reject(new Error(`${this.name} is not running.`)); return; }
      const id = ++this.seq; const timer = wait && setTimeout(() => { this.waiting.delete(id); reject(new Error(`${this.name} did not answer.`)); }, wait);
      this.waiting.set(id, { resolve: v => { clearTimeout(timer); resolve(v); }, reject: e => { clearTimeout(timer); reject(e); } }); this.write({ id, method, params });
    });
  }
  async call(method, params, wait) {
    await this.start();
    try { return await this.raw(method, params, wait); } catch (e) {
      if (e.code === -32000 || /auth/i.test(e.message) && /requir|sign|log/i.test(e.message)) throw coded(`${this.name} is not signed in. Sign in under Coding agents… in the model menu, or once in a terminal with: ${[this.def.cmd, ...(this.def.login || [])].join(' ')}`, 'signin-' + this.def.id);
      throw e;
    }
  }

  incoming(m) {
    if (m.method && m.id !== undefined) { this.request(m).then(result => this.write({ id: m.id, result }), e => this.write({ id: m.id, error: { code: -32601, message: e.message } })); return; }
    if (m.id !== undefined) { const w = this.waiting.get(m.id); this.waiting.delete(m.id); if (w) { if (m.error) w.reject(Object.assign(new Error(m.error.message || 'Error'), { code: m.error.code })); else w.resolve(m.result); } return; }
    if (m.method === 'session/update') this.update(m.params || {});
  }
  // What the agent reports while it works: text, thinking, tool calls, its plan, how full the context is.
  update({ sessionId, update: u = {} }) {
    const t = this.sessions.get(sessionId); if (!t || t.loading) return; const id = t.chatId;
    switch (u.sessionUpdate) {
      case 'agent_message_chunk': { const s = text(u.content); if (!s) break; t.msg ||= { id: `${sessionId}-m${++this.seq}`, text: '' }; t.msg.text += s; t.thought = null; this.hub.delta(id, t.msg.id, 'assistant', s); this.hub.answer(id, t.msg.text); break; }
      case 'agent_thought_chunk': { const s = text(u.content); if (!s) break; t.thought ||= `${sessionId}-t${++this.seq}`; this.hub.delta(id, t.thought, 'thinking', s); break; }
      case 'tool_call': case 'tool_call_update': {
        this.endMessage(t); const was = t.tools.get(u.toolCallId) || {}; const x = { ...was, ...Object.fromEntries(Object.entries(u).filter(([, v]) => v !== undefined && v !== null)) }; t.tools.set(u.toolCallId, x);
        const out = (x.content || []).map(c => c.type === 'diff' ? `${c.path}\n${c.newText ?? ''}` : c.type === 'content' ? text(c.content) : '').filter(Boolean).join('\n\n');
        const pics = pictures.within((x.content || []).filter(c => c.type === 'content').map(c => c.content));
        const where = (x.locations || []).map(l => l.path + (l.line ? ':' + l.line : '')).join('\n');
        const detail = x.rawInput && typeof x.rawInput === 'object' ? JSON.stringify(x.rawInput, null, 2) : where;
        const status = STATUS[x.status] || 'running';
        this.hub.put(id, { id: u.toolCallId, kind: 'tool', title: x.title || x.kind || 'Tool', detail: cap(detail), output: cap(out || (typeof x.rawOutput === 'string' ? x.rawOutput : '')), status, live: status === 'running', ...(pics.length ? { pics } : {}) }, status !== 'running'); break;
      }
      case 'plan': if (u.entries?.length) this.hub.put(id, { id: `plan-${sessionId}-${t.turn}`, kind: 'todo', steps: u.entries.map(e => ({ text: e.content, status: { in_progress: 'active', completed: 'done' }[e.status] || 'open' })) }); break;
      case 'usage_update': if (u.size) { const c = this.hub.chat(id); c.context = Math.min(100, Math.round(u.used / u.size * 100)); c.ctx = { used: u.used, max: u.size }; this.hub.changed(c); } break;
      case 'available_commands_update': t.commands = (u.availableCommands || []).map(x => ({ name: x.name, note: x.description || '' })); break;
      case 'config_option_update': t.config = u.configOptions || t.config; this.learn(t); break;
      case 'current_mode_update': if (t.modes) t.modes.currentModeId = u.currentModeId; break;
    }
  }
  endMessage(t) { if (!t.msg) return; this.hub.put(t.chatId, { id: t.msg.id, kind: 'assistant', text: t.msg.text, live: false }); t.msg = null; t.thought = null; }

  // Things the agent asks of us. Only permission is supported; files and terminals stay with the agent's own tools.
  async request(m) {
    const p = m.params || {};
    if (m.method !== 'session/request_permission') throw new Error('Not supported by Uniroof: ' + m.method);
    const t = this.sessions.get(p.sessionId); const opts = p.options || []; const pick = kind => opts.find(o => o.kind === kind)?.optionId;
    const chat = t && this.hub.chat(t.chatId); if (!chat) return { outcome: { outcome: 'cancelled' } };
    const step = p.toolCall || {}; const own = t.tools.get(step.toolCallId) || {}; const kind = step.kind || own.kind; const raw = step.rawInput || own.rawInput;
    const stop = this.hub.keeper?.tool(chat, `mcp__agent__${['read', 'search', 'think'].includes(kind) ? 'read' : kind === 'execute' ? 'run' : kind === 'delete' || kind === 'move' ? 'remove' : 'write'}`, { ...(raw && typeof raw === 'object' ? raw : {}), locations: step.locations || own.locations || [] });
    if (stop?.note) { this.hub.put(chat.id, { kind: 'tool', title: 'Blocked: ' + (step.title || own.title || 'a step'), detail: cap(JSON.stringify(raw || '', null, 2), 6000), output: stop.note, status: 'declined' }); this.hub.ruled(chat, step.title || own.title || 'a step', 'a hard block of the project', 'deny'); const no = pick('reject_once') || pick('reject_always'); return { outcome: no ? { outcome: 'selected', optionId: no } : { outcome: 'cancelled' } }; }
    if (chat.mode === 'full' && (pick('allow_once') || pick('allow_always'))) { this.hub.ruled(chat, step.title || own.title || 'a step', 'this chat never asks'); return { outcome: { outcome: 'selected', optionId: pick('allow_once') || pick('allow_always') } }; }
    const tc = p.toolCall || {}; const known = t.tools.get(tc.toolCallId) || {};
    const said = JSON.stringify(tc.rawInput || known.rawInput || '', null, 2); const r = await this.hub.ask(t.chatId, { ask: 'permission', title: `${this.name} wants to ${tc.title || known.title || 'use a tool'}`, tool: kind || 'tool', does: kind === 'execute' && raw?.command ? 'command' : undefined, folder: raw?.cwd || chat.cwd, once: !!pick('allow_once'), detail: cap(said), cut: said.length > 20000, always: !!pick('allow_always') });
    const id = r?.decision === 'always' ? pick('allow_always') || pick('allow_once') : r?.decision === 'allow' ? pick('allow_once') || pick('allow_always') : r ? pick('reject_once') || pick('reject_always') : null;
    return id ? { outcome: { outcome: 'selected', optionId: id } } : { outcome: { outcome: 'cancelled' } };
  }

  // The models the agent offered in its last session, remembered so the menu has them before the next one starts.
  learn(t) {
    const fromConfig = (t.config || []).find(o => o.category === 'model');
    const list = fromConfig ? (fromConfig.options || []).flatMap(o => o.options || [o]).map(o => ({ id: o.value, name: o.name, note: o.description || '' }))
      : (t.models?.availableModels || []).map(m => ({ id: m.modelId, name: m.name || m.modelId, note: m.description || '' }));
    if (list.length && JSON.stringify(list) !== JSON.stringify(this.known)) { this.known = list; this.remember({ models: list }); this.hub.router && delete this.hub.router.models[this.def.id]; }
  }
  async setModel(t, model) {
    const o = (t.config || []).find(x => x.category === 'model');
    if (o) { if (o.currentValue !== model) { const r = await this.call('session/set_config_option', { sessionId: t.id, configId: o.id, value: model }); t.config = r?.configOptions || t.config; } }
    else if (t.models && t.models.currentModelId !== model) { await this.call('session/set_model', { sessionId: t.id, modelId: model }); t.models.currentModelId = model; }
  }
  async setMode(t, mode) {
    const o = (t.config || []).find(x => x.category === 'mode'); const list = o ? (o.options || []).map(x => ({ id: x.value, name: x.name })) : t.modes?.availableModes || [];
    const fits = m => list.find(x => MODES[m]?.test(x.id) || MODES[m]?.test(x.name)); const want = fits(mode) || (mode === 'auto' ? fits('ask') : null); if (!want) return; // agents that call working unchecked "auto" are not taken at their word: without a checked mode it asks the user
    if (o) { if (o.currentValue !== want.id) { const r = await this.call('session/set_config_option', { sessionId: t.id, configId: o.id, value: want.id }); t.config = r?.configOptions || t.config; } }
    else if (t.modes.currentModeId !== want.id) { await this.call('session/set_mode', { sessionId: t.id, modeId: want.id }); t.modes.currentModeId = want.id; }
  }
  servers(chat) { // the chat-to-chat tools, when the agent can reach a local web address
    if (!this.caps.mcpCapabilities?.http || !this.peer) return []; const c = this.peer.config(chat.id);
    return [{ type: 'http', name: 'uniroof', url: c.url, headers: Object.entries(c.http_headers).map(([name, value]) => ({ name, value })) }];
  }
  async attach(chat, job) {
    await this.start(); if (chat.session && this.sessions.has(chat.session)) return this.sessions.get(chat.session);
    fs.mkdirSync(chat.cwd, { recursive: true }); const base = { cwd: path.resolve(chat.cwd), mcpServers: this.servers(chat) }; let r = null; let fresh = true;
    const t = { chatId: chat.id, tools: new Map(), turn: 0, msg: null, commands: [] };
    if (chat.session && this.caps.loadSession) { // an earlier session: the agent replays it, which is already on screen here
      t.loading = true; this.sessions.set(chat.session, t);
      r = await this.call('session/load', { sessionId: chat.session, ...base }).catch(() => null); t.loading = false; this.sessions.delete(chat.session);
      if (r) { r.sessionId = chat.session; fresh = false; }
    }
    if (!r) {
      if (chat.session && job) this.hub.carryOver(chat, job, this.hub.upTo(chat, job)); // the agent could not open it again: it reads the conversation instead
      const words = instructions(chat); const own = !!this.caps.sessionCapabilities?.systemPrompt; if (!own) t.intro = words; // before the session is set: a new chat is given the project's hub page
      r = await this.call('session/new', { ...base, ...(own ? { systemPrompt: words } : {}) });
    }
    Object.assign(t, { id: r.sessionId, models: r.models || null, modes: r.modes || null, config: r.configOptions || null, fresh: fresh && !this.caps.sessionCapabilities?.systemPrompt });
    this.sessions.set(r.sessionId, t); this.learn(t);
    chat.session = r.sessionId; chat.forkFrom = null; chat.activeModel = t.models?.currentModelId || (t.config || []).find(o => o.category === 'model')?.currentValue || null; this.hub.changed(chat); return t;
  }
  async turn(chat, job) {
    const t = await this.attach(chat, job); const want = job.run?.model || chat.model; t.turn++;
    if (want) await this.setModel(t, want).catch(() => {}); await this.setMode(t, chat.mode).catch(() => {});
    let words = job.text; if (t.fresh) { words = `[Uniroof: how this chat works]\n${t.intro || instructions(chat)}\n[End]\n\n${words}`; t.fresh = false; t.intro = ''; t.dirs = null; }
    const dirs = (this.hub.dirs?.(chat) || []).join('\n'); if (t.dirs === undefined || t.dirs === null) t.dirs = dirs; else if (t.dirs !== dirs) { t.dirs = dirs; words = `[Uniroof: the user changed which other folders this chat may use. Now: ${dirs ? dirs.replace(/\n/g, ', ') : 'none'}]\n\n${words}`; }
    const prompt = []; for (const f of job.files) { const type = IMAGE[path.extname(f.path).toLowerCase()]; if (type && this.caps.promptCapabilities?.image) prompt.push({ type: 'image', mimeType: type, data: fs.readFileSync(f.path).toString('base64') }); else words += attached(f.path); }
    prompt.unshift({ type: 'text', text: words });
    const r = await this.call('session/prompt', { sessionId: t.id, prompt }).finally(() => { this.endMessage(t); for (const [k, x] of t.tools) if (STATUS[x.status] === 'running' || !x.status) this.hub.put(t.chatId, { id: k, status: 'stopped', live: false }); t.tools.clear(); });
    if (r?.stopReason === 'refusal') throw new Error(`${this.name} declined to answer this.`);
    if (r?.stopReason === 'max_tokens') this.hub.put(chat.id, { kind: 'note', text: `${this.name} stopped: the answer or the conversation reached its size limit.` });
    if (r?.stopReason === 'max_turn_requests') this.hub.put(chat.id, { kind: 'note', text: `${this.name} stopped after the most steps it takes in one go. Send “go on” to continue.` });
  }
  async compact(chat, job) { // ACP has no call for this; agents that offer it do so as a command
    const t = await this.attach(chat, job); const c = t.commands.find(x => /^(compress|compact|summari[sz]e)$/i.test(x.name));
    if (!c) throw new Error(`${this.name} shortens its conversation by itself when it fills up.`);
    await this.call('session/prompt', { sessionId: t.id, prompt: [{ type: 'text', text: '/' + c.name }] }).finally(() => this.endMessage(t));
  }
  async commands(chat) { return this.sessions.get(chat.session)?.commands || []; }
  configure(chat, role) { const t = this.sessions.get(chat.session); if (t && role) t.fresh = true; // the instructions are said again with the next message
    if (t && !this.hub.state?.(chat.id)?.busy) this.setMode(t, chat.mode).catch(() => {}); }
  async stop(chat) { if (this.sessions.has(chat.session)) this.write({ method: 'session/cancel', params: { sessionId: chat.session } }); }
  async close(chat) {
    if (!this.sessions.has(chat.session)) return; await this.stop(chat);
    if (this.caps.sessionCapabilities?.close) this.raw('session/close', { sessionId: chat.session }, 5000).catch(() => {}); this.sessions.delete(chat.session);
  }
  closeAll() { const p = this.proc; if (!p) return; this.down(p); p.kill(); }
  idle() { return !this.sessions.size && !this.waiting.size; }
  pids() { return [this.proc?.pid].filter(Boolean); }

  // --- sign-in and the rest of what the app asks of every AI ---
  async status() {
    if (!locate(this.def.cmd)) return { signedIn: false, error: `${this.name} is not installed.`, code: 'missing-' + this.def.id };
    try {
      await this.start(); if (!this.caps.auth?.status) return { signedIn: true, plan: '', email: '' };
      const s = await this.raw('auth/status', {}, 10000); return { signedIn: s?.state !== 'unauthenticated', plan: '', email: s?.accounts?.[0]?.name || '' };
    } catch (e) { return { signedIn: false, error: e.message, code: e.code }; }
  }
  async signIn() {
    await this.start(); const m = this.auth.find(a => (a.type || 'agent') === 'agent' && /oauth|login|google|github|browser|account/i.test(a.id + a.name)) || this.auth.find(a => (a.type || 'agent') === 'agent');
    if (!m) throw new Error(`Sign in to ${this.name} once in the terminal: ${[this.def.cmd, ...(this.def.login || [])].join(' ')}`);
    await this.call('authenticate', { methodId: m.id });
  }
  async signOut() { if (this.caps?.auth?.logout) await this.call('logout', {}); }
  async refreshUsage() {} // ACP reports how full the context is, not plan limits
  async models() { return this.known; }
  list() { return [{ id: 'main', name: '', active: true, usage: null }]; }
  async look() { return { ...(await this.status()), usage: null }; }
  async history() { return []; }
}
module.exports = { Acp };
