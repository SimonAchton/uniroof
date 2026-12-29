'use strict';
// Claude chats: runs Anthropic's own Claude Code program (bundled with the Agent SDK) with the user's own sign-in.
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { spawn } = require('node:child_process');
const { cleanEnv, attached } = require('./env.cjs'); const { peerTools, instructions, OURS, SENDS, describe: ours } = require('./peer-tools.cjs'); const usage = require('./usage.cjs'); const pictures = require('./pictures.cjs'); const transcript = require('./transcript.cjs');
const { Program } = require('./claude-program.cjs');
const { WIN, fold } = require('./platform.cjs');
const REST = { idle: 15 * 60e3, most: 4 * 3600e3 }; // a chat's program is closed this long after its last answer; what it left running keeps it open, each for at most the second time
const MODES = { plan: 'plan', ask: 'default', edit: 'acceptEdits', auto: 'auto', full: 'bypassPermissions' };
const IMAGES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const coded = (msg, code) => Object.assign(new Error(msg), { code });
const flat = c => typeof c === 'string' ? c : Array.isArray(c) ? c.map(b => b.type === 'text' ? b.text : b.type === 'image' ? '[image]' : '').join('\n') : '';
const cap = (s, n = 20000) => s.length > n ? s.slice(0, n) + '\n… (shortened)' : s;

function describe(name, i = {}) {
  if (name.startsWith('mcp__uniroof__')) return ours(name.slice('mcp__uniroof__'.length), i);
  const file = i.file_path && path.basename(i.file_path);
  return ({
    Bash: i.description || i.command, PowerShell: i.description || i.command, Read: `Read ${file}`, Edit: `Edited ${file}`, Write: `Wrote ${file}`,
    Glob: `Looked for ${i.pattern}`, Grep: `Searched for ${i.pattern}`, WebSearch: `Searched the web: ${i.query}`, WebFetch: `Read ${i.url}`,
    Agent: `Helper: ${i.description}${i.model ? ` (${i.model}${i.effort ? ', ' + i.effort : ''})` : ''}`, Skill: `Used skill ${i.skill}`,
  })[name] || name.replace(/^mcp__/, '').replace(/__/g, ': ');
}
const looked = (name, i) => name === 'Read' && pictures.IS.test(i?.file_path || '') ? { pics: [i.file_path] } : {}; // a picture that was read is shown
function detail(name, i = {}) {
  if (i.command) return i.command;
  if (name === 'Edit') return `${i.file_path}\n- ${String(i.old_string).replace(/\n/g, '\n- ')}\n+ ${String(i.new_string).replace(/\n/g, '\n+ ')}`;
  if (name === 'Write') return `${i.file_path}\n${i.content}`;
  return JSON.stringify(i, null, 2);
}

// What a question is about, for whoever answers it without sitting here (approvals.cjs).
const DOES = { Bash: 'command', PowerShell: 'command', Edit: 'files', MultiEdit: 'files', Write: 'files', NotebookEdit: 'files', Read: 'files', Glob: 'files', Grep: 'files', WebFetch: 'web', WebSearch: 'web' };
const about = (chat, name, i = {}, o = {}) => ({ tool: name, folder: chat.cwd, does: DOES[name], ...(DOES[name] === 'files' ? { paths: [i.file_path || i.notebook_path || i.path || chat.cwd, ...[name === 'Glob' && i.pattern, name === 'Grep' && i.glob].filter(Boolean).map(g => path.resolve(chat.cwd, i.path || '', g))] } : {}), ...(i.dangerouslyDisableSandbox ? { wider: true } : {}) });

// Helper agents Claude can start by itself, one per size of task.
const HELPERS = {
  'quick-helper': { description: 'Lookups, searches, listing, simple edits and other small well-defined tasks. Cheapest and fastest.', model: 'haiku', effort: 'low', prompt: 'Do exactly the task you are given, briefly. Report the result and where you found it.' },
  worker: { description: 'Ordinary well-specified work: a feature, a bug with a known cause, tests, a draft, data analysis.', model: 'sonnet', effort: 'medium', prompt: 'Complete the task you are given and check your result. Report what you did, what you checked and anything left open.' },
  expert: { description: 'Hard problems only: unknown causes, architecture, subtle bugs, demanding reviews.', model: 'opus', effort: 'high', prompt: 'Solve the task you are given carefully and verify your conclusions. Report the result, the evidence and any remaining doubt.' },
};

class Claude {
  constructor(hub, dir, account = { id: 'main' }, program = new Program(dir)) { this.hub = hub; this.dir = dir; this.account = account; this.program = program; this.runs = new Map(); }
  get sdk() { return this.program.sdk(); }

  env() { this.account.prepare?.(); return { ...cleanEnv(), ...(this.account.dir ? { CLAUDE_CONFIG_DIR: this.account.dir } : {}) }; }
  // Tool servers the user added to Claude Code are kept in main's own state file, which other accounts do not read.
  servers(cwd) {
    if (!this.account.dir) return {}; const same = p => fold(path.resolve(p));
    try { const s = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.claude.json'), 'utf8')); return { ...s.mcpServers, ...Object.entries(s.projects || {}).find(([k]) => same(k) === same(cwd))?.[1].mcpServers }; } catch { return {}; }
  }
  async open(chat, want) {
    const { query, createSdkMcpServer, tool } = await this.sdk;
    const run = { todos: new Map(), input: [], wake: null, closed: false, done: null, own: null, held: null, work: new Map(), quiet: Date.now(), mode: chat.mode, blocks: new Map(), streamed: new Set() };
    async function* feed() { while (!run.closed) { if (run.input.length) yield run.input.shift(); else await new Promise(r => { run.wake = r; }); } }
    const server = createSdkMcpServer({ name: 'uniroof', version: '1.0.0', alwaysLoad: true,
      tools: peerTools(this.hub, chat.id).map(t => tool(t.name, t.description, t.schema, t.run, { annotations: { readOnlyHint: t.readOnly } })) });
    fs.mkdirSync(chat.cwd, { recursive: true }); run.model = want.model || null; run.effort = want.effort || null;
    run.q = query({ prompt: feed(), options: {
      cwd: chat.cwd, additionalDirectories: this.hub.dirs?.(chat) || [], pathToClaudeCodeExecutable: this.program.exe, env: { ...this.env(), CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1', CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: '1' },
      ...(want.model ? { model: want.model } : {}), ...(want.effort ? { effort: want.effort } : {}), agents: HELPERS,
      hooks: { PreToolUse: [{ hooks: [async i => this.blocked(chat, i)], timeout: 20 }, { matcher: 'Agent', hooks: [i => this.helper(chat, i)], timeout: 20 }] },
      ...(chat.session ? { resume: chat.session } : chat.forkFrom ? { resume: chat.forkFrom, forkSession: true } : {}),
      systemPrompt: { type: 'preset', preset: 'claude_code', append: instructions(chat) }, settingSources: ['user', 'project', 'local'],
      thinking: { type: 'adaptive', display: 'summarized' }, includePartialMessages: true,
      permissionMode: MODES[chat.mode], ...(chat.mode === 'full' ? { allowDangerouslySkipPermissions: true } : {}),
      mcpServers: { ...this.servers(chat.cwd), uniroof: server }, disallowedTools: ['ListAgents'],
      allowedTools: OURS.map(n => 'mcp__uniroof__' + n),
      canUseTool: (name, input, o) => this.permit(chat, name, input, o),
      stderr: s => { run.stderr = ((run.stderr || '') + s).slice(-2000); },
    } });
    this.runs.set(chat.id, run); this.pump(chat, run); return run;
  }
  // The user's hard blocks. A hook decides before every step, also in full access and for Claude's own helper agents.
  blocked(chat, i) {
    const r = this.hub.keeper?.tool(chat, i.tool_name, i.tool_input); if (!r) return {}; if (r.note) this.hub.ruled?.(chat, 'a hard block of the project', 'deny');
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', ...(r.input ? { permissionDecision: 'allow', updatedInput: r.input } : { permissionDecision: 'deny', permissionDecisionReason: r.note }) } };
  }
  // Gives a general helper without a chosen model the one that fits its task.
  async helper(chat, i) {
    const t = i.tool_input || {}; if (chat.model || !this.hub.router || t.model || (t.subagent_type && t.subagent_type !== 'general-purpose')) return {};
    const l = await this.hub.router.label(`${t.description}\n${t.prompt}`); const m = await this.hub.router.pick('claude', l.kind, l.level, chat);
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow', updatedInput: { ...t, model: m.model, effort: m.effort } } };
  }
  async pump(chat, run) {
    let failure = null;
    try { for await (const m of run.q) this.message(chat, run, m); } catch (e) { failure = e; }
    run.closed = true; this.hub.spend?.over(chat, run); if (this.runs.get(chat.id) === run) this.runs.delete(chat.id);
    for (const d of [run.done, run.own]) d?.reject(failure || new Error('Claude stopped unexpectedly.' + (run.stderr ? '\n' + run.stderr : '')));
  }
  message(chat, run, m) {
    this.hub.spend?.claude(chat, run, m);
    if (m.type === 'system' && m.subtype === 'init') {
      chat.activeModel = m.model;
      if (chat.session !== m.session_id) { run.fresh = !chat.session; run.previous = chat.session; run.fork = chat.forkFrom; chat.session = m.session_id; chat.forkFrom = null; }
      this.hub.changed(chat); return;
    }
    if (m.type === 'system' && m.subtype === 'background_tasks_changed') { // always the whole list of what still runs
      run.work = new Map(m.tasks.filter(t => !t.ambient).map(t => [t.task_id, run.work.get(t.task_id) || { at: Date.now(), name: t.description }])); run.quiet = Date.now(); this.rest(chat, run); return;
    }
    if (m.type === 'system' && m.subtype === 'session_state_changed') { if (m.state === 'idle') { if (run.held && run.done) this.finish(chat, run, run.held); run.own?.resolve(run.work.size > 0); } return; }
    if (m.type === 'rate_limit_event') { this.used(usage.claudeEvent(m.rate_limit_info, this.usage)); return; }
    if (m.type === 'system' && m.subtype === 'task_started' && m.subagent_type) { this.hub.agent(chat.id, m.task_id, { name: m.description }); return; }
    if (m.type === 'system' && m.subtype === 'task_notification') { this.hub.agent(chat.id, m.task_id, null); return; }
    if (m.parent_tool_use_id) return; // helper agents: only their final result is shown
    if (!run.done && !run.own && (m.type === 'assistant' || m.type === 'stream_event' && m.event.type === 'message_start')) this.woke(chat, run);
    if (m.type === 'stream_event') { this.stream(chat, run, m.event); return; }
    if (m.type === 'assistant') {
      m.message.content.forEach((b, n) => {
        if (b.type === 'text' && !run.streamed.has(m.message.id) && b.text.trim() && !m.error) this.hub.put(chat.id, { id: `${m.message.id}:t${n}`, kind: 'assistant', text: b.text });
        if (b.type === 'tool_use' && this.todo(chat, run, b)) return;
        if (b.type === 'tool_use' && !['AskUserQuestion', 'EnterPlanMode', 'ExitPlanMode'].includes(b.name) && !SENDS.some(n => b.name === 'mcp__uniroof__' + n))
          this.hub.put(chat.id, { id: b.id, kind: 'tool', title: describe(b.name, b.input), detail: cap(detail(b.name, b.input)), status: 'running', live: true, ...looked(b.name, b.input) }, false);
      });
    }
    if (m.type === 'user' && Array.isArray(m.message.content)) {
      for (const b of m.message.content) if (b.type === 'tool_result' && run.newTask?.has(b.tool_use_id)) { const id = flat(b.content).match(/#(\w+)/)?.[1]; if (id) { run.todos.set(id, run.newTask.get(b.tool_use_id)); this.showTodos(chat, run); } run.newTask.delete(b.tool_use_id); }
      for (const b of m.message.content) { const tool = b.type === 'tool_result' && this.hub.items(chat.id).find(i => i.id === b.tool_use_id); if (!tool) continue; const pics = tool.pics ? [] : pictures.within(b.content);
        this.hub.put(chat.id, { id: b.tool_use_id, status: b.is_error ? 'failed' : 'done', output: cap(flat(b.content)), live: false, ...(pics.length ? { pics } : {}) }); }
    }
    if (m.type === 'result') { // one that answers a report from what it left running, while a message waits: that message is answered next, or was answered along with it when nothing follows
      if (run.done && m.origin?.kind === 'task-notification') run.held = m; else this.finish(chat, run, m);
    }
  }
  finish(chat, run, m) {
      const text = m.result ?? (m.errors || []).join('\n'); const d = run.done || run.own; run.done = run.held = null; run.todos.clear(); if (!d) return; if (!m.is_error) this.measure(chat, run);
      if (m.is_error && /not logged in|\/login|invalid api key|authentication/i.test(text)) {
        if (run.fresh) { chat.session = null; chat.forkFrom = run.fork || null; } // nothing was said yet: start clean after signing in
        d.reject(coded('Claude is not signed in yet.', 'signin-claude'));
      } else if (m.is_error && /usage limit|limit reached|hit your .*limit/i.test(text)) d.reject(coded(text, 'limit'));
      else if (m.is_error) d.reject(new Error(text || 'Claude could not finish this answer.'));
      else { run.fresh = false; this.hub.answer(chat.id, text); d.resolve(run.work.size > 0); }
  }
  // Claude began to answer by itself, because something it left running reported back. For the hub that is a turn like any other.
  woke(chat, run) {
    const own = run.own = {}; own.over = new Promise((resolve, reject) => Object.assign(own, { resolve, reject })); clearTimeout(run.idle);
    const end = e => { run.own = null; if (e?.code) this.shut(chat.id); const now = Date.now(); if (![...run.work.values()].some(w => now - w.at >= REST.most)) run.quiet = now; this.rest(chat, run); }; own.over.then(() => end(), end); // an endless one that reports for ever does not put off the end
    this.hub.woken?.(chat, own.over);
  }
  // Sets when the program of a chat that does nothing is closed.
  rest(chat, run) {
    clearTimeout(run.idle); if (run.closed || run.done || run.own) return; if (run.mode !== chat.mode) this.narrow(chat, run);
    run.idle = setTimeout(() => {
      const left = [...run.work.values()].map(w => w.name).filter(Boolean).join(', '); this.shut(chat.id); if (left) this.hub.put(chat.id, { kind: 'note', text: `No longer waiting for what was left running here, after ${REST.most / 3600e3} hours: ${left}` });
    }, Math.max(0, Math.max(run.quiet + REST.idle, ...[...run.work.values()].map(w => w.at + REST.most)) - Date.now())); run.idle.unref?.();
  }
  // It may go on by itself for hours: the access the user has chosen meanwhile counts for that too. Full access waits for the next message.
  narrow(chat, run) { const mode = run.mode = chat.mode; if (mode !== 'full') run.q.setPermissionMode(MODES[mode]).catch(() => { if (this.runs.get(chat.id) === run && !run.done) this.shut(chat.id); }); }
  used(u) { this.usage = u; this.hub.emit('event', { type: 'usage', provider: 'claude', account: this.account.id, usage: u }); }
  async plan(q) { const r = await q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }); if (r.rate_limits_available) this.used(usage.claude(r)); }
  measure(chat, run) { // after an answer: how full the conversation is, and at most once a minute how much of the plan is used
    run.q.getContextUsage().then(u => { chat.context = Math.round(u.percentage); chat.ctx = { used: u.totalTokens, max: u.maxTokens, model: u.model, parts: u.categories.filter(p => p.kind !== 'free' && !p.isDeferred && p.tokens > 0).map(p => ({ name: p.name, tokens: p.tokens, reserved: p.kind === 'buffer' })) }; this.hub.changed(chat); }).catch(() => {});
    if (Date.now() - (this.asked || 0) > 60e3) { this.asked = Date.now(); this.plan(run.q).catch(() => {}); }
  }
  // Claude's own to-do list, kept as one item per answer. Returns true when the tool call was part of it.
  todo(chat, run, b) {
    const map = { completed: 'done', in_progress: 'active' }; const i = b.input || {};
    if (b.name === 'TodoWrite') { run.todos = new Map((i.todos || []).map((t, n) => [String(n), { text: t.content, status: map[t.status] || 'open' }])); this.showTodos(chat, run); return true; }
    if (b.name === 'TaskCreate') { (run.newTask ||= new Map()).set(b.id, { text: i.subject, status: 'open' }); return true; }
    if (b.name === 'TaskUpdate') { const t = run.todos.get(String(i.taskId)); if (t && i.status === 'deleted') run.todos.delete(String(i.taskId)); else if (t) { if (i.subject) t.text = i.subject; if (i.status) t.status = map[i.status] || 'open'; } this.showTodos(chat, run); return true; }
    return b.name === 'TaskList' || b.name === 'TaskGet';
  }
  showTodos(chat, run) { if (!run.todos.size) return; const t = this.hub.state(chat.id).turn; if (!t) return; t.todoId ||= 'todo-' + Date.now(); this.hub.put(chat.id, { id: t.todoId, kind: 'todo', steps: [...run.todos.values()].map(x => ({ ...x })) }); }
  stream(chat, run, e) {
    if (e.type === 'message_start') { run.msg = e.message.id; run.streamed.add(run.msg); run.blocks.clear(); }
    else if (e.type === 'content_block_start') { const kind = { text: 'assistant', thinking: 'thinking' }[e.content_block.type]; if (kind) run.blocks.set(e.index, { id: `${run.msg}:${e.index}`, kind }); }
    else if (e.type === 'content_block_delta') { const b = run.blocks.get(e.index); const t = e.delta.text ?? e.delta.thinking; if (b && t) { b.any = true; this.hub.delta(chat.id, b.id, b.kind, t); } }
    else if (e.type === 'content_block_stop') { const b = run.blocks.get(e.index); if (b?.any) this.hub.put(chat.id, { id: b.id, live: false }); }
  }
  async permit(chat, name, input, o) {
    if (name === 'AskUserQuestion') {
      const a = await this.hub.ask(chat.id, { ask: 'question', questions: input.questions.map(q => ({ id: q.question, header: q.header, question: q.question, options: q.options, multi: q.multiSelect })) }, o.signal);
      if (!a?.answers) return { behavior: 'deny', message: 'The user did not answer.' };
      return { behavior: 'allow', updatedInput: { ...input, answers: Object.fromEntries(Object.entries(a.answers).map(([k, v]) => [k, v.join(', ')])) } };
    }
    if (name === 'ExitPlanMode') { // shown like any answer; the window offers "Carry out the plan" under it
      if (input.plan) this.hub.put(chat.id, { kind: 'assistant', text: input.plan }); return { behavior: 'deny', message: 'The plan is now shown to the user, who decides whether to go ahead. Do not repeat it. End your turn with one short sentence.' };
    }
    const session = (o.suggestions || []).map(s => ({ ...s, destination: 'session' }));
    const text = detail(name, input); const a = await this.hub.ask(chat.id, { ask: 'permission', ...about(chat, name, input), title: o.title || `Claude wants to use ${o.displayName || name}`, reason: o.decisionReason,
      detail: cap(text), cut: text.length > 20000, always: session.length > 0 && !o.suppressAlwaysAllowRule }, o.signal);
    if (a?.decision === 'allow') return { behavior: 'allow', updatedInput: input };
    if (a?.decision === 'always') return { behavior: 'allow', updatedInput: input, updatedPermissions: session };
    return { behavior: 'deny', message: a?.by ? `Declined by the project manager chat "${a.by.title}" on ${a.by.computer}, not by the user. Its reason: ${a.reason}` : 'The user declined this action.' };
  }

  async turn(chat, job) {
    let run = this.runs.get(chat.id); if (run?.own) { await run.own.over.catch(() => {}); if (this.hub.state(chat.id).turn?.stopped) return; run = this.runs.get(chat.id); }
    if (run?.stale) { this.shut(chat.id); run = null; }
    const want = job.run || { model: chat.model, effort: chat.effort };
    if (run && ((want.model || null) !== run.model || (want.effort || null) !== run.effort)) {
      try { await run.q.applyFlagSettings({ model: want.model || null, effortLevel: want.effort || null }); run.model = want.model || null; run.effort = want.effort || null; }
      catch { this.shut(chat.id); run = null; } // reopened below with the new model
    }
    run ||= await this.open(chat, want); clearTimeout(run.idle);
    const content = []; let text = job.text;
    for (const f of job.files) {
      const type = IMAGES[path.extname(f.path).toLowerCase()];
      if (type && fs.statSync(f.path).size < 5e6) content.push({ type: 'image', source: { type: 'base64', media_type: type, data: fs.readFileSync(f.path, 'base64') } });
      else text += attached(f.path);
    }
    content.push({ type: 'text', text });
    try {
      await new Promise((resolve, reject) => { run.done = { resolve, reject }; run.input.push({ type: 'user', message: { role: 'user', content }, parent_tool_use_id: null }); run.wake?.(); });
    } catch (e) { if (e.code) this.shut(chat.id); throw e; }
    finally { run.quiet = Date.now(); this.rest(chat, run); }
  }
  compact(chat, job) { return this.turn(chat, { ...job, text: '/compact' }); }
  async commands(chat) {
    const run = this.runs.get(chat.id); const list = q => q.supportedCommands(); const l = run ? await list(run.q) : await (this.cmds ||= new Map()).get(chat.cwd) || await this.aside(list, { cwd: fs.existsSync(chat.cwd) ? chat.cwd : this.dir, settingSources: ['user', 'project', 'local'] });
    (this.cmds ||= new Map()).set(chat.cwd, l); return l.filter(c => !c.builtin).map(c => ({ name: c.name, note: c.description }));
  }
  configure(chat) { const r = this.runs.get(chat.id); if (r) { r.stale = true; this.rest(chat, r); } } // reopened with the new settings on the next message
  async stop(chat) {
    const run = this.runs.get(chat.id); if (!run) return;
    await Promise.race([run.q.interrupt().catch(() => {}), new Promise(r => setTimeout(r, 4000))]);
    setTimeout(() => { if (run.done || run.own) this.shut(chat.id); }, 4000).unref?.();
  }
  shut(id) { const r = this.runs.get(id); if (!r) return; this.runs.delete(id); r.closed = true; clearTimeout(r.idle); r.wake?.(); r.q.close(); }
  async close(chat) { this.shut(chat.id); }
  closeAll() { this.login?.kill(); for (const id of [...this.runs.keys()]) this.shut(id); }

  // --- account, models, existing chats ----------------------------------------------------------------------
  async quick(instructions, input, schema) { // one cheap question outside every chat
    const { query } = await this.sdk; const abort = new AbortController(); const stop = setTimeout(() => abort.abort(), 15000);
    try {
      for await (const m of query({ prompt: input, options: { cwd: this.dir, env: this.env(), pathToClaudeCodeExecutable: this.program.exe, model: 'haiku', effort: 'low', systemPrompt: instructions, tools: [], settingSources: [], persistSession: false, maxTurns: 3, outputFormat: { type: 'json_schema', schema }, abortController: abort } }))
        if (m.type === 'result') return m.structured_output || null;
    } finally { clearTimeout(stop); }
    return null;
  }
  exec(args, onSpawn) {
    return new Promise((ok, bad) => {
      const p = spawn(this.program.exe, args, { env: this.env(), windowsHide: true }); onSpawn?.(p); let out = '';
      p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; }); p.on('error', bad); p.on('close', code => ok({ code, out }));
    });
  }
  async status() {
    try { this.program.check(); const { out } = await this.exec(['auth', 'status']); const s = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1)); return { signedIn: !!s.loggedIn, plan: s.subscriptionType || '', api: !!s.loggedIn && !s.subscriptionType && s.authMethod !== 'claude.ai', email: s.email || '', org: s.orgId || '' }; }
    catch (e) { return { signedIn: false, error: e.message, code: e.code }; }
  }
  // Opens Claude's own program in its own window, unchanged. The person chooses there between a subscription, an API account and the rest, and Uniroof
  // only asks it now and then whether somebody is signed in. It never sees the sign-in itself.
  // On macOS and Linux the same program opens the sign-in page in the browser; the person has chosen the kind of account before (main.cjs).
  async signIn(_, way = 'claudeai') {
    this.program.check(); this.login?.kill();
    if (!WIN) {
      let cancelled = false, mine; const r = await this.exec(['auth', 'login', '--' + way], p => { mine = this.login = { kill: () => { cancelled = true; p.kill(); } }; }).finally(() => { if (this.login === mine) this.login = null; });
      if (cancelled) throw new Error('Sign-in was cancelled.'); if (r.code !== 0) throw new Error('Sign-in was not completed.'); return;
    }
    const already = (await this.status()).signedIn; let over = false, cancelled = false;
    const p = spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'start "Sign in to Claude" /wait "%UNIROOF_CLAUDE%" /login'], { cwd: this.dir, env: { ...this.env(), UNIROOF_CLAUDE: this.program.exe }, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true });
    const shut = () => { if (!over) spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/T', '/F', '/PID', String(p.pid)], { stdio: 'ignore', windowsHide: true }).on('error', () => {}); };
    const mine = this.login = { kill: () => { cancelled = true; shut(); } }; const closed = new Promise((ok, bad) => { p.on('close', ok); p.on('error', bad); }).finally(() => { over = true; if (this.login === mine) this.login = null; });
    if (!already) (async () => { while (!over) { await new Promise(r => setTimeout(r, 1500)); if (!over && (await this.status()).signedIn) { setTimeout(shut, 1500); return; } } })(); // signed in: the window has done its work
    await closed; if (cancelled) throw new Error('Sign-in was cancelled.'); if (!(await this.status()).signedIn) throw new Error('Sign-in was not completed.');
  }
  cancelSignIn() { this.login?.kill(); }
  async signOut() { await this.exec(['auth', 'logout']); }
  async aside(fn, o = {}) { // opens Claude without a conversation, only to ask it about itself
    const { query } = await this.sdk; let end; const idle = new Promise(r => { end = r; });
    const q = query({ prompt: (async function* () { await idle; })(), options: { cwd: this.dir, env: this.env(), pathToClaudeCodeExecutable: this.program.exe, settingSources: [], persistSession: false, ...o } });
    try { return await fn(q); } finally { end(); q.close(); }
  }
  models() {
    return this.aside(async q => { const l = await q.supportedModels(); await this.plan(q).catch(() => {}); return l.map(m => ({ id: m.value, name: m.displayName, note: (m.description || '').replace(/\s*·\s*\$.*$/, ''), efforts: m.supportedEffortLevels || [], isDefault: m.value === 'default' })); });
  }
  refreshUsage() { return this.aside(q => this.plan(q)); }
  async history(limit) {
    const { listSessions } = await this.sdk;
    return (await listSessions({ limit, includeProgrammatic: false })).map(s => ({ provider: 'claude', id: s.sessionId, title: s.customTitle || s.summary || s.firstPrompt || 'Untitled', cwd: s.cwd, updatedAt: s.lastModified }));
  }
  async changedAt(chat) { const { getSessionInfo } = await this.sdk; return (await getSessionInfo(chat.session, { dir: chat.cwd }))?.lastModified || 0; }
  // look: only for a look, so just the newest pictures are taken out of the file.
  async readHistory(h, look) {
    const items = []; const file = transcript.find(path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects'), h.id);
    const rows = file ? await transcript.read(file) : (await (await this.sdk).getSessionMessages(h.id, h.cwd ? { dir: h.cwd } : {})).filter(m => m.type !== 'system').map(m => ({ uuid: m.uuid, type: m.type, content: m.message?.content }));
    const tidy = t => t.replace(/<system-reminder[^>]*>[\s\S]*?<\/system-reminder[^>]*>/g, '').replace(/<\/?(command-[a-z]+|local-command-[a-z]+)>/g, ' ').trim();
    rows.forEach((m, at) => {
      if (m.type === 'shortened') { items.push({ id: m.uuid, kind: 'note', cut: true, text: 'Shortened here for the AI, to free up room.' }); return; }
      const c = m.content; const blocks = typeof c === 'string' ? [{ type: 'text', text: c }] : c || []; const first = items.length;
      blocks.forEach((b, n) => {
        if (b.type === 'text' && tidy(b.text) && !/^\s*<task-notification>/.test(b.text)) items.push({ id: `${m.uuid}:${n}`, kind: m.type, text: tidy(b.text) });
        if (b.type === 'tool_use') items.push({ id: b.id, kind: 'tool', title: describe(b.name, b.input), detail: cap(detail(b.name, b.input), 4000), status: 'done', ...looked(b.name, b.input) });
      });
      const pics = blocks.filter(b => b.type === 'image'); if (m.type !== 'user' || !pics.length) return; const files = pics.map(b => ({ name: 'Picture', path: !look || at > rows.length - 400 ? pictures.keep(b.source?.data, b.source?.media_type) : null }));
      if (items.length > first) items[first].files = files; else items.push({ id: `${m.uuid}:p`, kind: 'user', text: '', files });
    });
    return items;
  }
}
module.exports = { Claude, REST };
