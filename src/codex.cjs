'use strict';
// GPT chats: talks to OpenAI's own Codex program ("codex app-server") with its sign-in: the one the ChatGPT/Codex desktop app installed, or the Codex command line program.
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const readline = require('node:readline'); const { spawn } = require('node:child_process');
const { cleanEnv, attached } = require('./env.cjs'); const { instructions, SENDS, describe: ours } = require('./peer-tools.cjs'); const usage = require('./usage.cjs'); const { newest, none } = require('./gpt-from.cjs'); const { WIN, MAC } = require('./platform.cjs'); const { locate } = require('./agents.cjs');
const pictures = require('./pictures.cjs');
const IMAGE = /\.(png|jpe?g|gif|webp)$/i;
const cap = (s, n = 20000) => s && s.length > n ? s.slice(0, n) + '\n… (shortened)' : s || '';
const coded = (msg, code) => Object.assign(new Error(msg), { code });
const SANDBOX = { ask: 'read-only', edit: 'workspace-write', full: 'danger-full-access' };
const POLICY = {
  ask: { type: 'readOnly', networkAccess: false },
  edit: { type: 'workspaceWrite', writableRoots: [], networkAccess: false, excludeTmpdirEnvVar: false, excludeSlashTmp: false },
  full: { type: 'dangerFullAccess' },
};
SANDBOX.plan = SANDBOX.ask; POLICY.plan = POLICY.ask; SANDBOX.auto = SANDBOX.edit; POLICY.auto = POLICY.edit;
const policy = (mode, dirs) => POLICY[mode].type === 'workspaceWrite' ? { ...POLICY[mode], writableRoots: dirs } : POLICY[mode];
const reviewer = mode => mode === 'auto' ? 'auto_review' : 'user'; // auto: a second model decides on risky steps instead of the user
const approval = mode => mode === 'full' ? 'never' : 'on-request';

function findCodex() {
  if (MAC) for (const top of ['/Applications', path.join(os.homedir(), 'Applications')]) for (const app of ['ChatGPT', 'Codex']) for (const p of ['codex-cli/bin/codex', 'codex']) { const f = path.join(top, app + '.app', 'Contents', 'Resources', p); if (fs.existsSync(f)) return f; }
  if (!WIN) return locate('codex');
  const root = path.join(process.env.LOCALAPPDATA || '', 'OpenAI', 'Codex', 'bin'); let best = null; let dirs = [];
  try { dirs = fs.readdirSync(root); } catch { return null; }
  for (const d of dirs) { const f = path.join(root, d, 'codex.exe'); try { const t = fs.statSync(f).mtimeMs; if (!best || t > best.t) best = { f, t }; } catch { /* not a version folder */ } }
  return best?.f || null;
}

// Commands arrive wrapped in the shell that runs them; show only the command itself.
function plain(cmd = '') {
  const m = cmd.match(/^"?[^"]*?(?:powershell|pwsh)(?:\.exe)?"?\s+(?:-\w+\s+)*?-(?:Command|c)\s+([\s\S]+)$/i) || cmd.match(/^"?[^"]*?cmd(?:\.exe)?"?\s+(?:\/\w+\s+)*?\/c\s+([\s\S]+)$/i) || cmd.match(/^(?:\S*\/)?(?:ba|z)?sh\s+-l?c\s+([\s\S]+)$/);
  if (!m) return cmd; const c = m[1].trim(); const q = c[0];
  return (q === '"' || q === "'") && c.at(-1) === q ? (q === '"' ? c.slice(1, -1).replace(/\\(["\\])/g, '$1') : c.slice(1, -1).replace(/'"'"'|''/g, "'")) : c;
}
const model = m => (m || '').replace(/^gpt-([\d.]+)-(\w)(\w*)$/, (_, v, a, b) => `GPT-${v} ${a.toUpperCase()}${b}`);

const some = pics => pics.length ? { pics } : {};
// One Codex item -> one transcript item, used both live and for existing chats.
function mapItem(it) {
  const status = { inProgress: 'running', completed: 'done', failed: 'failed', declined: 'declined' }[it.status] || 'done';
  switch (it.type) {
    case 'userMessage': { const text = it.content.filter(c => c.type === 'text').map(c => c.text).join('\n').trim(); return text && { kind: 'user', text }; }
    case 'agentMessage': case 'plan': return it.text && { kind: 'assistant', text: it.text };
    case 'reasoning': { const text = (it.summary.length ? it.summary : it.content).join('\n\n'); return text && { kind: 'thinking', text }; }
    case 'commandExecution': { const c = plain(it.command); const one = c.replace(/\s+/g, ' '); return { kind: 'tool', title: one.length > 90 ? one.slice(0, 90) + '…' : one, detail: cap(c), output: cap(it.aggregatedOutput), status }; }
    case 'collabAgentToolCall': return it.tool !== 'spawnAgent' ? null : { kind: 'tool', title: `Helper: ${(it.prompt || '').replace(/\s+/g, ' ').slice(0, 80)}${it.model ? ` (${model(it.model)}${it.reasoningEffort ? ', ' + it.reasoningEffort : ''})` : ''}`, detail: cap(it.prompt), status };
    case 'subAgentActivity': return it.kind !== 'started' ? null : { kind: 'tool', title: `Helper started${it.agentPath ? ': ' + it.agentPath.split('/').pop().replace(/_/g, ' ') : ''}${it.model ? ` (${model(it.model)}${it.reasoningEffort ? ', ' + it.reasoningEffort : ''})` : ''}`, status: 'done' };
    case 'fileChange': return { kind: 'tool', title: 'Changed ' + it.changes.map(c => path.basename(c.path)).join(', '), detail: cap(it.changes.map(c => `${c.path}\n${c.diff}`).join('\n\n')), paths: it.changes.flatMap(c => [c.path, c.kind?.move_path].filter(Boolean)), status };
    case 'mcpToolCall':
      if (it.server === 'uniroof') {
        if (SENDS.includes(it.tool) && status !== 'failed') return null; // shown as its own "sent" card
        return { kind: 'tool', title: ours(it.tool, it.arguments), status, output: cap(it.error?.message) };
      }
      return { kind: 'tool', title: `${it.server}: ${it.tool}`, ...some(pictures.within(it.result?.content)), detail: cap(JSON.stringify(it.arguments, null, 2)), output: cap(it.error?.message || (it.result?.content || []).map(c => c.text || '').join('\n')), status };
    case 'webSearch': return { kind: 'tool', title: `Searched the web${it.query ? ': ' + it.query : ''}`, status: 'done' };
    case 'imageGeneration': return { kind: 'picture', text: '', status, files: it.savedPath ? [{ path: pictures.keepFile(it.savedPath) || it.savedPath, name: path.basename(it.savedPath) }] : [] };
    case 'imageView': return { kind: 'tool', title: `Looked at ${path.basename(it.path)}`, detail: it.path, status, pics: [it.path] };
    default: return null;
  }
}

// The OpenAI app's own browser and screen tools only work inside that app. Chats here use the browser pane instead.
const OWN_TOOLS = ['browser', 'unified-computer-use'].flatMap(n => ['-c', `plugins.${n}@openai-bundled.enabled=false`]);
const refused = m => m.tool_name === 'apply_patch' ? 'changing ' + [...String(m.tool_input?.command || '').matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/gm)].map(x => path.basename(x[1])).join(', ') : String(m.tool_input?.command || m.tool_name).replace(/\s+/g, ' ').slice(0, 80);
class Codex {
  constructor(hub, peer, account = { id: 'main' }) { this.hub = hub; this.account = account; this.peer = peer; this.waiting = new Map(); this.threads = new Map(); this.parents = new Map(); this.quicks = new Map(); this.names = new Map(); this.skills = new Map(); this.seq = 0; this.outdated = new Set(); this.bare = new Set(); this.helpers = new Map(); this.using = new Map(); }
  used(s) { if (s.limitId && s.limitId !== (this.limitId ||= s.limitId)) return; this.usage = usage.gpt(s, this.usage); this.hub.emit('event', { type: 'usage', provider: 'gpt', account: this.account.id, usage: this.usage }); } // other buckets are for single models

  start() { return this.ready ||= this.boot().catch(e => { this.ready = null; throw e; }); }
  async boot() {
    await this.ending; // the one before may still hold its chats
    const exe = findCodex();
    if (!exe) throw coded(WIN || MAC ? 'The ChatGPT/Codex desktop app was not found on this computer. Install it once and sign in, then try again.' : 'Codex was not found on this computer. Install it with npm install -g @openai/codex, then start Uniroof again.', 'missing-gpt');
    this.account.prepare?.(); const own = this.account.dir ? { CODEX_HOME: this.account.dir, CODEX_SQLITE_HOME: path.join(os.homedir(), '.codex') } : {}; // the list of chats is shared with main
    const p = this.proc = spawn(exe, [...OWN_TOOLS, 'app-server'], { env: { ...cleanEnv(), ...own }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    p.stderr.on('data', d => { this.stderr = ((this.stderr || '') + d).slice(-2000); }); p.stdin.on('error', () => {});
    p.on('error', () => this.down(p)); p.on('exit', (code, signal) => { this.exit = signal || code; this.down(p); });
    readline.createInterface({ input: p.stdout }).on('line', l => { let m; try { m = JSON.parse(l); } catch { return; } this.incoming(m); });
    await this.raw('initialize', { clientInfo: { name: 'uniroof', title: 'Uniroof', version: '0.1.0' }, capabilities: { experimentalApi: true } });
    this.write({ method: 'initialized' });
  }
  down(p) {
    if (this.proc !== p) return; this.proc = null; this.ready = null; this.hooked = null; this.bare.clear(); this.login?.({ error: 'Sign-in was not completed.' });
    const e = new Error('The GPT connection closed. Send your message again to reconnect.');
    for (const w of this.waiting.values()) w.reject(e); this.waiting.clear();
    for (const t of this.threads.values()) t.done?.reject(e); this.threads.clear();
  }
  write(m) { this.proc?.stdin.write(JSON.stringify(m) + '\n'); }
  raw(method, params) {
    return new Promise((resolve, reject) => {
      if (!this.proc) { reject(new Error('GPT is not connected.')); return; }
      const id = ++this.seq; this.waiting.set(id, { resolve, reject }); this.write({ id, method, params });
    });
  }
  async call(method, params) { await this.start(); return this.raw(method, params); }

  incoming(m) {
    if (m.method && m.id !== undefined) { this.request(m).then(result => this.write({ id: m.id, result }), e => this.write({ id: m.id, error: { code: -32601, message: e.message } })); return; }
    if (m.id !== undefined) { const w = this.waiting.get(m.id); this.waiting.delete(m.id); if (w) { if (m.error) w.reject(new Error(m.error.message)); else w.resolve(m.result); } return; }
    const p = m.params || {}; const quick = this.quicks.get(p.threadId);
    if (quick) { if (m.method === 'item/completed' && p.item.type === 'agentMessage') quick.text = p.item.text; if (m.method === 'turn/completed') quick.done(p.turn.status === 'completed' ? quick.text : ''); return; }
    if (m.method === 'account/rateLimits/updated') { this.used(p.rateLimits); return; }
    if (m.method === 'account/login/completed') { this.login?.(p); return; }
    if (m.method === 'thread/started' && p.thread.parentThreadId) { this.parents.set(p.thread.id, p.thread.parentThreadId); this.names.set(p.thread.id, p.thread.agentNickname || p.thread.agentRole || 'Helper agent'); return; }
    if (m.method === 'thread/settings/updated' || m.method === 'model/rerouted') this.using.set(p.threadId, p.threadSettings?.model || p.toModel); // the model it really uses
    if (this.parents.has(p.threadId)) { // a helper agent GPT started itself
      let top = p.threadId; while (this.parents.has(top) && !this.threads.has(top)) top = this.parents.get(top); const o = this.threads.get(top)?.chatId; if (!o) return; this.spent(m, p, this.helpers, o, this.threads.get(top));
      if (m.method === 'turn/started') this.hub.agent(o, p.threadId, { name: this.names.get(p.threadId) || 'Helper agent' }); else if (m.method === 'turn/completed') this.hub.agent(o, p.threadId, null); return;
    }
    const t = this.threads.get(p.threadId); if (!t) return; const id = t.chatId; this.spent(m, p, this.threads, id);
    switch (m.method) {
      case 'turn/started': t.turnId = p.turn.id; if (t.stopWanted) this.interrupt(p.threadId, t); break;
      case 'item/agentMessage/delta': this.hub.delta(id, p.itemId, 'assistant', p.delta); break;
      case 'item/reasoning/summaryTextDelta': this.hub.delta(id, p.itemId, 'thinking', p.delta); break;
      case 'item/reasoning/summaryPartAdded': if (p.summaryIndex > 0) this.hub.delta(id, p.itemId, 'thinking', '\n\n'); break;
      case 'item/started': {
        if (['userMessage', 'agentMessage', 'reasoning'].includes(p.item.type)) break;
        const x = mapItem(p.item); if (x) this.hub.put(id, { id: p.item.id, ...x, live: true }, false); break;
      }
      case 'item/completed': {
        if (p.item.type === 'userMessage') break;
        const x = mapItem(p.item); if (x) this.hub.put(id, { id: p.item.id, ...x, live: false });
        if (p.item.type === 'agentMessage' && p.item.text) this.hub.answer(id, p.item.text); break;
      }
      case 'turn/plan/updated': if (p.plan.length) this.hub.put(id, { id: 'plan-' + p.turnId, kind: 'todo', steps: p.plan.map(s => ({ text: s.step, status: { inProgress: 'active', completed: 'done' }[s.status] || 'open' })) }); break;
      case 'thread/tokenUsage/updated': { const u = p.tokenUsage; if (u.modelContextWindow) { const c = this.hub.chat(id); c.context = Math.min(100, Math.round(u.last.totalTokens / u.modelContextWindow * 100)); c.ctx = { used: u.last.totalTokens, max: u.modelContextWindow }; this.hub.changed(c); } break; }
      case 'error': if (!p.willRetry) t.error = p.error; break;
      case 'turn/completed': {
        const d = t.done; const e = p.turn.error || t.error; t.done = null; t.turnId = null; t.error = null; if (!d) break;
        if (p.turn.status !== 'failed') d.resolve();
        else d.reject(e?.codexErrorInfo === 'unauthorized' ? coded('GPT is not signed in.', 'signin-gpt') : e?.codexErrorInfo === 'usageLimitExceeded' ? coded(e.message, 'limit') : new Error(e?.message || 'GPT could not finish this answer.'));
        break;
      }
    }
  }

  // For the usage of the project. Helper agents are kept in a list of their own; what comes for another turn than the running one was used before.
  spent(m, p, list, id, top) { this.hub.spend?.safe(() => {
    const u = this.hub.spend; let t = list.get(p.threadId); if (!t) list.set(p.threadId, t = {}); if (m.method === 'turn/started' && top) t.turnId = p.turn.id; if (m.method === 'item/completed') { const i = p.item; u.gptItem(t, i); if (i.model) for (const x of i.receiverThreadIds || [i.agentThreadId]) if (x && !this.using.has(x)) this.using.set(x, i.model); } if (m.method !== 'thread/tokenUsage/updated') return;
    const c = this.hub.chat(id); u.gpt(c, t, p.tokenUsage, { sub: top && p.threadId, model: this.using.get(p.threadId) || t.model || top?.model || c.activeModel, idle: p.turnId !== t.turnId });
  }); }

  // Things Codex asks of us: approvals, questions, tool confirmations.
  async request(m) {
    const p = m.params || {}; let tid = p.threadId;
    while (tid && !this.threads.has(tid) && this.parents.has(tid)) tid = this.parents.get(tid); // helper agents ask through their parent chat
    const t = this.threads.get(tid); const ask = a => t ? this.hub.ask(t.chatId, a) : Promise.resolve(null);
    const decide = async a => { const r = await ask({ ask: 'permission', always: true, ...a }); return { decision: r?.decision === 'allow' ? 'accept' : r?.decision === 'always' ? 'acceptForSession' : r ? 'decline' : 'cancel' }; };
    switch (m.method) {
      case 'currentTime/read': return { currentTimeAt: Math.floor(Date.now() / 1000) };
      case 'item/commandExecution/requestApproval':
        return decide({ title: p.networkApprovalContext ? `GPT wants to connect to ${p.networkApprovalContext.host}` : 'GPT wants to run a command', reason: p.reason, detail: cap(plain(p.command || '')), cut: plain(p.command || '').length > 20000, tool: 'command', does: 'command', folder: p.cwd || t && this.hub.chat(t.chatId).cwd, wider: !!(p.networkApprovalContext || p.additionalPermissions) });
      case 'item/fileChange/requestApproval': {
        const it = t && this.hub.items(t.chatId).find(i => i.id === p.itemId);
        return decide({ title: 'GPT wants to change files', reason: p.reason, detail: it?.detail || p.grantRoot || '', cut: /\n… \(shortened\)$/.test(it?.detail || ''), tool: 'file change', does: 'files', paths: it?.paths, folder: t && this.hub.chat(t.chatId).cwd, wider: !!p.grantRoot });
      }
      case 'item/permissions/requestApproval': {
        const r = await ask({ ask: 'permission', title: 'GPT asks for more access', wider: true, reason: p.reason, detail: JSON.stringify(p.permissions, null, 2), always: true });
        const ok = r?.decision === 'allow' || r?.decision === 'always';
        return { permissions: ok ? p.permissions : {}, scope: r?.decision === 'always' ? 'session' : 'turn' };
      }
      case 'item/tool/requestUserInput': {
        const r = await ask({ ask: 'question', questions: p.questions.map(q => ({ id: q.id, header: q.header, question: q.question, options: q.options || [], secret: q.isSecret })) });
        return { answers: Object.fromEntries(Object.entries(r?.answers || {}).map(([k, v]) => [k, { answers: v }])) };
      }
      case 'mcpServer/elicitation/request': {
        const yes = { action: 'accept', content: {}, _meta: null }; const no = { action: 'decline', content: null, _meta: null };
        if (p.serverName === 'uniroof') return yes; // our own chat-to-chat tools
        if (p.mode !== 'form' || Object.keys(p.requestedSchema?.properties || {}).length) return no;
        const r = await ask({ ask: 'permission', title: `GPT wants to use ${p.serverName}`, reason: p.message, detail: '' });
        return r?.decision === 'allow' ? yes : no;
      }
      default: throw new Error('Not supported by Uniroof: ' + m.method);
    }
  }

  // The user's hard blocks. Codex runs our hook before every step, also in full access; only ours is marked as trusted, and only for the chats that need it.
  guardHook() { return this.hooked ||= this.makeHook().catch(e => { this.hooked = null; throw e; }); }
  async makeHook() {
    const url = this.peer.hook(this, m => this.blocked(m)); const lost = 'Uniroof could not check this step against the blocks of the user, so it was not carried out.';
    const command = WIN ? `curl.exe -s -f --data-binary "@-" ${url}; if ($LASTEXITCODE) { [Console]::Error.WriteLine("${lost}"); exit 2 }` : `curl -s -f --data-binary @- ${url} || { echo "${lost}" >&2; exit 2; }`;
    const hooks = { PreToolUse: [{ hooks: [{ type: 'command', command, timeout: 20 }] }] };
    const r = await this.call('thread/start', { cwd: os.tmpdir(), ephemeral: true, approvalPolicy: 'never', sandbox: 'read-only', config: { hooks } }); const l = await this.call('hooks/list', { threadId: r.thread.id }).catch(() => null); this.raw('thread/unsubscribe', { threadId: r.thread.id }).catch(() => {});
    const own = l?.data.flatMap(e => e.hooks).find(h => h.command === command); if (!own) throw new Error('This project has blocks, and the GPT program on this computer is too old to keep to them. Update the ChatGPT app, or use Claude for this chat.');
    return { ...hooks, state: { [own.key]: { trusted_hash: own.currentHash } } };
  }
  blocked(m) {
    let id = m.session_id; while (id && !this.threads.has(id)) id = this.parents.get(id); const c = this.threads.has(id) && this.hub.chat(this.threads.get(id).chatId);
    const r = c ? this.hub.keeper?.tool(c, m.tool_name, m.tool_input) : { note: 'Uniroof does not know this chat, so the step was not carried out.' }; if (!r || r.input) return {};
    if (c) this.hub.put(c.id, { kind: 'tool', title: 'Blocked: ' + refused(m), detail: cap(String(m.tool_input?.command || JSON.stringify(m.tool_input, null, 2)), 6000), output: r.note, status: 'declined' }); // Codex itself does not show refused steps
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: r.note } };
  }
  async family(name, from) { return newest(this.modelList ||= await this.models(), name, from)?.id; }
  // A chat without a model of its own gets the default of Codex, which may be older than its project allows.
  async allowed(chat, want) { const from = !want.model && this.hub.gptFrom?.(chat); if (!from) return want; const model = await this.family('sol', from); if (!model) throw none(from); return { ...want, model }; }
  // Codex keeps a chat it once opened in memory and does not notice when it goes on elsewhere (another account, the other app). Only a restart reads it again.
  quiet() { return !this.quicks.size && !this.waiting.size && !this.login && ![...this.threads.values()].some(t => t.done); }
  renew() { if (this.outdated.size && this.quiet()) this.closeAll(); }
  async attach(chat, want) {
    if (this.bare.has(chat.session) && this.hub.keeper?.of(chat)) { // loaded before its project had blocks: Codex only takes up our check in a new program
      this.threads.delete(chat.session); this.outdated.add(chat.session); if (!this.quiet()) this.hub.put(chat.id, { kind: 'note', text: 'Waiting for the other GPT chats to finish, so that the new blocks count here too.' });
    }
    while (this.outdated.has(chat.session)) { this.renew(); if (this.outdated.has(chat.session)) await new Promise(r => setTimeout(r, 400)); if (this.hub.state?.(chat.id).turn?.stopped) throw new Error('Stopped.'); }
    if (chat.session && this.threads.has(chat.session)) return this.threads.get(chat.session);
    fs.mkdirSync(chat.cwd, { recursive: true });
    const from = this.hub.gptFrom?.(chat); const of = n => this.family(n, from).catch(() => null); const sol = await of('sol') || (from ? want.model : null), luna = await of('luna'), astra = from ? await of('astra') || sol : await of('astra');
    const sizes = sol && luna && astra ? `\n- Model for each built-in helper agent: ${luna} at low effort for lookups, searches and simple edits; ${sol} at medium effort for ordinary work; ${astra} at high effort only for hard problems.${from ? ` Never one older than GPT-${from}: this project does not allow it.` : ''}` : '';
    const hooks = this.hub.keeper?.of(chat) ? await this.guardHook() : null;
    const base = { cwd: chat.cwd, approvalPolicy: approval(chat.mode), approvalsReviewer: reviewer(chat.mode), sandbox: SANDBOX[chat.mode], developerInstructions: instructions(chat) + sizes,
      config: { ...(hooks ? { hooks } : {}), 'mcp_servers.uniroof': { ...this.peer.config(chat.id), tool_timeout_sec: 1800 }, project_doc_fallback_filenames: ['CLAUDE.md'], project_doc_max_bytes: 65536, ...(sol ? { 'agents.default_subagent_model': sol, 'agents.default_subagent_reasoning_effort': 'medium' } : {}) }, ...(want.model ? { model: want.model } : {}) };
    const r = chat.session ? await this.call('thread/resume', { threadId: chat.session, excludeTurns: true, ...base })
      : chat.forkFrom ? await this.call('thread/fork', { threadId: chat.forkFrom, excludeTurns: true, ...base })
        : await this.call('thread/start', base);
    if (hooks) this.bare.delete(r.thread.id); else this.bare.add(r.thread.id);
    const t = { chatId: chat.id, done: null, turnId: null }; this.threads.set(r.thread.id, t);
    chat.session = r.thread.id; chat.forkFrom = null; chat.activeModel = r.model; this.hub.changed(chat); return t;
  }
  async turn(chat, job) {
    const a = await this.call('account/read', { refreshToken: false });
    if (!a.account && a.requiresOpenaiAuth) throw coded('GPT is not signed in yet.', 'signin-gpt');
    const want = await this.allowed(chat, job.run || { model: chat.model, effort: chat.effort }); const list = this.modelList ||= await this.models().catch(() => null); const m = list?.find(x => want.model ? x.id === want.model : x.isDefault);
    const model = want.model || m?.id; const effort = want.effort || m?.defaultEffort; // both named every time: Codex keeps the previous values otherwise
    const t = await this.attach(chat, want); if (model) t.model = model; t.stopWanted = false; const images = []; let text = job.text;
    const skill = job.skill && { type: 'skill', name: job.skill.name, path: job.skill.path }; if (skill) text = text.replace(/^\//, '$');
    for (const f of job.files) if (IMAGE.test(f.path)) images.push({ type: 'localImage', path: f.path }); else text += attached(f.path);
    await new Promise((resolve, reject) => {
      t.done = { resolve, reject };
      this.raw('turn/start', { threadId: chat.session, input: [{ type: 'text', text, text_elements: [] }, ...(skill ? [skill] : []), ...images], cwd: chat.cwd, summary: 'auto',
        approvalPolicy: approval(chat.mode), approvalsReviewer: reviewer(chat.mode), sandboxPolicy: policy(chat.mode, this.hub.dirs?.(chat) || []), ...(model ? { model } : {}), ...(effort ? { effort } : {}), ...(model ? { collaborationMode: { mode: chat.mode === 'plan' ? 'plan' : 'default', settings: { model, reasoning_effort: effort || null, developer_instructions: null } } } : {}) })
        .catch(e => { t.done = null; reject(e); });
    });
  }
  async compact(chat, job) { const t = await this.attach(chat, await this.allowed(chat, job.run || {})); await new Promise((resolve, reject) => { t.done = { resolve, reject }; this.raw('thread/compact/start', { threadId: chat.session }).catch(e => { t.done = null; reject(e); }); }); }
  async commands(chat) { const r = await this.call('skills/list', { cwds: [chat.cwd] }); return r.data.flatMap(e => e.skills).filter(s => s.enabled).map(s => ({ name: s.name, note: s.interface?.shortDescription || s.shortDescription || s.description, path: s.path })); }
  configure(chat, role) { if (role && chat.session) this.close(chat); } // rejoined with the new instructions on the next message
  interrupt(threadId, t) { return this.raw('turn/interrupt', { threadId, turnId: t.turnId }).catch(() => {}); }
  async stop(chat) { const t = this.threads.get(chat.session); if (!t) return; t.stopWanted = true; if (t.turnId) await this.interrupt(chat.session, t); }
  async close(chat, changing) { // changing: the chat goes on, or went on, outside this program
    if (this.threads.has(chat.session)) { await this.stop(chat); this.threads.delete(chat.session); if (changing) this.outdated.add(chat.session); } this.renew();
  }
  closeAll() { const p = this.proc; this.outdated.clear(); if (!p) return; this.ending = this.gone(); this.down(p); p.kill(); }
  idle() { return !this.threads.size && !this.quicks.size && !this.waiting.size && !this.login; }
  gone() { const p = this.proc; return p && new Promise(r => { p.once('exit', r); setTimeout(r, 3000).unref?.(); }); }

  // --- account, models, existing chats ----------------------------------------------------------------------
  async status() {
    try {
      const a = await this.call('account/read', { refreshToken: false });
      if (a.account) this.raw('account/rateLimits/read').then(r => this.used(r.rateLimits)).catch(() => {});
      return { signedIn: !!a.account, plan: a.account?.planType || '', email: a.account?.email || '' };
    } catch (e) { return { signedIn: false, error: e.message, code: e.code }; }
  }
  async signIn(openUrl) {
    const r = await this.call('account/login/start', { type: 'chatgpt' }); openUrl(r.authUrl);
    await new Promise((ok, bad) => {
      const timer = setTimeout(() => bad(new Error('Sign-in was not completed.')), 10 * 60e3);
      this.loginId = r.loginId; this.login = p => { this.login = null; clearTimeout(timer); if (p.success) ok(); else bad(new Error(p.error || 'Sign-in failed.')); };
    });
  }
  cancelSignIn() { if (!this.login) return; this.raw('account/login/cancel', { loginId: this.loginId }).catch(() => {}); this.login({ error: 'Sign-in was cancelled.' }); }
  async signOut() { await this.call('account/logout'); }
  async refreshUsage() { this.used((await this.call('account/rateLimits/read')).rateLimits); }
  async models() {
    return (await this.call('model/list', { limit: 50 })).data.map(m => ({ id: m.model || m.id, name: m.displayName, note: m.description, efforts: m.supportedReasoningEfforts.map(e => e.reasoningEffort), defaultEffort: m.defaultReasoningEffort, isDefault: m.isDefault }));
  }
  async quick(instructions, input, schema) { // one cheap question outside every chat; leaves nothing in the user's history
    const luna = await this.family('luna'); const r = await this.call('thread/start', { ephemeral: true, model: luna, cwd: os.tmpdir(), sandbox: 'read-only', approvalPolicy: 'never', baseInstructions: instructions, config: { mcp_servers: {} } });
    const id = r.thread.id; const timer = setTimeout(() => this.quicks.get(id)?.done(''), 15000);
    try { const text = await new Promise((ok, bad) => { this.quicks.set(id, { text: '', done: ok }); this.raw('turn/start', { threadId: id, input: [{ type: 'text', text: input, text_elements: [] }], effort: 'low', outputSchema: schema }).catch(bad); }); return JSON.parse(text); }
    finally { clearTimeout(timer); this.quicks.delete(id); this.raw('thread/unsubscribe', { threadId: id }).catch(() => {}); }
  }
  async changedAt(chat) { return (await this.call('thread/read', { threadId: chat.session, includeTurns: false })).thread.updatedAt * 1000; }
  async history(limit) { // the first page brings Codex's own list up to date by reading its files; doing that for every page takes ten seconds each
    const out = []; let cursor = null;
    do { const r = await this.call('thread/list', { limit: Math.min(100, limit - out.length), cursor, sortKey: 'updated_at', ...(cursor ? { useStateDbOnly: true } : {}) }); out.push(...r.data); cursor = r.nextCursor; } while (cursor && out.length < limit);
    return out.map(t => ({ provider: 'gpt', id: t.id, title: t.name || t.preview.replace(/\s+/g, ' ').slice(0, 80) || 'Untitled', cwd: t.cwd, updatedAt: t.updatedAt * 1000 }));
  }
  async readHistory(h, look) {
    const out = []; let cursor = null; const sent = i => (i.content || []).map(c => c.type === 'localImage' ? { path: look ? c.path : pictures.keepFile(c.path) || c.path, name: path.basename(c.path) } : c.type === 'image' ? { path: pictures.keep(...(/^data:(image\/\w+);base64,([^]+)$/.exec(c.url || '') || []).slice(1).reverse()), name: 'Picture' } : null).filter(Boolean);
    do {
      const r = await this.call('thread/turns/list', { threadId: h.id, limit: 30, cursor, sortDirection: 'desc', itemsView: 'full' }); cursor = r.data.length ? r.nextCursor : null;
      for (const t of r.data) out.push(t.items.map(i => { const files = i.type === 'userMessage' ? sent(i) : []; const x = i.type === 'contextCompaction' ? { kind: 'note', cut: true, text: 'Shortened here for the AI, to free up room.' } : mapItem(i) || (files.length ? { kind: 'user', text: '' } : null); return x && { id: `${t.id}:${i.id}`, ...x, ...(files.length ? { files } : {}), ...(x.output ? { output: x.output.slice(0, 4000) } : {}) }; }).filter(Boolean));
    } while (cursor);
    return out.reverse().flat();
  }
}
module.exports = { Codex, findCodex };
