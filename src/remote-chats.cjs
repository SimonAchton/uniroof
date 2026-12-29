'use strict';
// This computer's chats, used from another of the user's computers. Everything the other side may do is listed here by name; nothing else is reachable.
const fs = require('node:fs'); const path = require('node:path'); const { fold } = require('./platform.cjs'); const { reach, visible } = require('./computer.cjs'); const { far, uid, NAMES } = require('./hub.cjs'); const { DIR: BRIEF } = require('./brief.cjs'); const { fine } = require('./team.cjs'); const { reserved, note } = require('./approvals.cjs'); const { inside, film, FILM } = require('./open.cjs');
const IMAGE = /\.(png|jpe?g|gif|webp)$/i; const SAFE = ['ask', 'plan']; const EVENTS = ['chat', 'removed', 'project', 'project-removed', 'groups', 'item', 'delta', 'usage', 'models', 'agents', 'term', 'term-end', 'board', 'peers'];

const only = (o, keys) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => keys.includes(k)));
const TEAM = ['teamProjects', 'joinProject', 'waiting', 'approve', 'assign', 'outcome', 'stopped', 'projectUsage']; // for the project of several computers; the window with the chats has no use for them
const project = ({ accounts, team, joined, shared, ...p }) => p; const agent = ({ command, install, ...a }) => a; // which sign-ins and programs are used here stays here

function chats(hub, api, data) {
  const kept = path.join(data, 'attachments');
  // A film belongs to the chat that shows it, and lies in its folders.
  const media = (may, f, chat) => FILM.test(f) ? reach(may, 'files', 'read') ? film(hub, chat, f) : null : typeof f === 'string' && path.isAbsolute(f) && IMAGE.test(f) && (inside(f, kept) || inside(f, path.join(data, 'computers', 'tests')) || reach(may, 'files', 'read') && [...hub.chats, ...hub.projects].some(c => inside(f, c.cwd))) ? f : null;
  const attach = name => { const d = path.join(kept, uid().slice(0, 8)); fs.mkdirSync(d, { recursive: true }); return path.join(d, path.basename(String(name || 'file').replace(/\\/g, '/')).replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/^\.+|[. ]+$/g, '').slice(-80) || 'file'); };

  const working = new Map(); // guest id -> what it has set going here, to be ended when it is shut out
  function end(id) { for (const w of working.get(id) || []) { w.over = true; for (const t of w.terms) hub.terminals?.close(t); for (const t of w.typed) if (!w.terms.has(t)) hub.terminals?.write(t, '\x03'); } working.delete(id); hub.stopOver().catch(() => {}); }

  const again = ({ guest, name, ask }) => { const me = { name, guest, ask, over: false, terms: new Set(), typed: new Set() }; if (!working.has(guest)) working.set(guest, new Set()); working.get(guest).add(me); return me; }; // what it had set going before a crash still ends when it is shut out

  // --- a project that several computers work on (the other end is team.cjs) ---------------------------------------
  const views = pid => hub.chats.filter(c => c.projectId === pid).map(c => hub.view(c));
  function joinProject(o, guest, me, all) { // the project there gets its place here: a folder in the shared folder, or one the user has here already
    let p = o.id && hub.projects.find(p => p.id === o.id); if (!p && o.own) throw new Error('That project was removed there. Take the computer out of the project and add it again.');
    const by = `${guest.id} ${o.key}`; if (!p) { const root = hub.computers.host?.worker.root; if (!root) throw new Error('That computer does not let others use it right now.'); let cwd;
      for (let i = 1; ; i++) { cwd = path.join(root, fine(o.folder || o.name) + (i > 1 ? ` ${i}` : '')); p = hub.projects.find(p => fold(path.resolve(p.cwd)) === fold(cwd)); if (p ? p.joined === by : o.id && i === 1 || !fs.existsSync(cwd) || !fs.readdirSync(cwd).length) break; } // a folder that belongs to something else is left alone, also when it has the same name
      fs.mkdirSync(cwd, { recursive: true }); if (!p) { p = hub.createProject({ name: String(o.name || 'Project').slice(0, 80), cwd }); hub.project(p.id).joined = by; hub.store.save(); } }
    if (hub.project(p.id).shared !== guest.id) { hub.project(p.id).shared = guest.id; hub.store.save(); } me.joined.set(p.id, hub.project(p.id).joined === by); hub.peersFromHome(hub.project(p.id), all ? o.peers : null, me.joined.get(p.id), guest.id); const top = hub.computers.host?.worker.root; return { id: p.id, name: p.name, folder: p.cwd, peers: hub.peersHere(hub.project(p.id), guest.id), place: top && inside(p.cwd, top) ? path.relative(top, p.cwd).split(path.sep).join('/') : null, chats: views(p.id) };
  }
  // What the project has used here: totals only. Kinds of work the user changed at its home count here too, if that computer has every right.
  function projectUsage(o, me, all) {
    if (!me.joined.has(o.project)) throw new Error('That project is not shared with this computer.'); const p = hub.project(o.project); if (all && me.joined.get(p.id)) hub.spend.setKinds(p.id, o.kinds); if (all && o.earlier) hub.spend.earlier(p.id); return hub.spend.totals(p.id);
  }
  function assign(o, guest, all, me) {
    if (!me.joined.has(o.project)) throw new Error('That project is not shared with this computer.'); const p = hub.project(o.project); const item = String(o.item); const had = hub.chats.find(c => c.projectId === p.id && hub.items(c.id).some(i => i.id === item)); if (had) return hub.view(had); // it came before, and only the answer got lost
    hub.peersFromHome(p, all ? o.peers : null, me.joined.get(p.id), guest.id);
    const shared = hub.computers.host?.worker.root; const ours = shared && inside(p.cwd, shared); if (ours && !p.brief && fs.existsSync(path.join(p.cwd, BRIEF))) hub.updateProject(p.id, { brief: true });
    const key = b => `${b.kind} ${b.place || b.command}`.toLowerCase(); const more = (Array.isArray(o.blocks) ? o.blocks : []).filter(b => !(p.blocks || []).some(x => key(x) === key(b) && (x.access === b.access || x.access === 'none'))); if (ours && more.length) try { hub.setBlocks(p.id, [...(p.blocks || []), ...more], true); } catch { /* means nothing here */ } // the user's blocks go along; none is ever taken away
    let c = o.chat && hub.chats.find(c => c.id === o.chat); if (o.chat && (!c || c.projectId !== p.id)) throw new Error('That chat was deleted there or moved out of the project.');
    const mode = all ? (['ask', 'edit', 'auto', 'full'].includes(o.mode) ? o.mode : 'ask') : 'ask'; c ||= hub.create({ title: String(o.title || '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'New chat', projectId: p.id, cwd: p.cwd, mode, ai: hub.providers[o.ai] ? o.ai : null }); const text = String(o.text).slice(0, 200000); const from = String(o.from || 'A chat').slice(0, 80);
    const put = outcome => { if (hub.chats.includes(c)) { hub.put(c.id, { id: item, outcome: { ...outcome, peers: hub.peersHere(p, guest.id) } }); if (o.once && outcome.state === 'done') hub.update(c.id, { archived: true }); } };
    hub.enqueue(c, { depth: 1, replyTo: null, files: [], done: r => put(r.stopped ? { state: 'stopped' } : r.error ? { state: 'failed', text: r.error.message } : { state: 'done', text: (r.answer || '').slice(0, 100000) }), item: { id: item, kind: 'peer', text, fromTitle: `${from} on ${guest.name}` },
      text: `[Message from another chat] From "${from}" on another computer, "${guest.name}". Not from the user. ${o.reply === false ? 'No answer is expected.' : 'Finish the work before you end your turn: only your final answer is sent back.'} ${ours ? 'You work in this computer\'s copy of the project folder. What you create or change in it is copied back by itself, so keep results inside it and name them in your answer. If a file you need is missing, say so.' : 'This computer has its own copy of the project. Share what you changed the way the project does it, for example through Git, and say in your answer what it is.'}\n\n${text}` });
    hub.emit('used', { type: 'work', name: guest.name, title: c.title }); return hub.view(c);
  }
  function outcome(chat, item) {
    const c = hub.chats.find(c => c.id === chat); const i = c && hub.items(c.id).find(i => i.id === item); if (!i) return { state: 'missing' }; if (i.outcome) return i.outcome; if (i.cancelled) return { state: 'stopped' };
    const s = hub.state(c.id); return s.turn?.job.item.id === item || s.queue.some(j => j.item.id === item) ? { state: 'working' } : { state: 'lost' };
  }

  // --- approvals, for the project manager there ------------------------------------------------------------------
  const ours = (me, o) => { const c = hub.chats.find(c => c.id === o.chat); if (!c || !me.joined.has(o.project) || c.projectId !== o.project) throw new Error('That chat is not in this project there.'); return c; };
  const mine = (me, c, i) => me.joined.get(c.projectId) ? reserved(i, { dirs: [c.cwd, ...hub.dirs(c)], data }) : 'that project was set up at that computer, not from here'; // joined: what this computer itself wrote down when it made the project
  // What a chat waits for. In full only where the manager may answer it; of everything else no more than that it is there.
  function waiting(o, guest, me) {
    const c = ours(me, o); const on = !!hub.computers.host?.approves(guest.id); return { on, list: hub.asking(c.id).map(i => { const user = mine(me, c, i); const tool = i.tool && visible(String(i.tool)).slice(0, 80);
      return on && !user ? { id: i.id, ask: i.ask, title: i.title, tool, reason: i.reason, folder: i.folder || c.cwd, detail: i.detail, cut: i.cut, user } : { id: i.id, ask: i.ask, title: i.ask === 'question' ? 'A question to the user' : `${NAMES[c.provider] || 'It'} asks for an approval`, tool, folder: '', held: true, user }; }) };
  }
  // Allows one step or declines it, never more. The first answer counts, whoever gives it.
  function approve(o, guest, me) {
    const c = ours(me, o); const by = { title: visible(String(o.by || 'Project manager').replace(/\s+/g, ' ')).slice(0, 80), computer: guest.name }; const reason = String(o.reason || '').trim().slice(0, 1000); const i = hub.asking(c.id).find(i => i.id === o.ask);
    const no = i && mine(me, c, i); const bad = !hub.computers.host?.approves(guest.id) ? 'The user has not turned on there that the project manager may answer approvals. Only the user can, at that computer: Usage, Computers, This computer.'
      : !['allow', 'deny'].includes(o.decision) ? 'Only allow (once) or deny is possible.' : o.decision === 'deny' && !reason ? 'Say why it is declined.' : !i ? 'It is no longer open: the user or someone else has answered it already, or the chat was stopped.' : no ? `Only the user can answer this, because ${no}.` : null;
    const row = { via: 'manager tool', chat: c.title, id: c.id, ...(i ? { ask: i.id, tool: i.tool, command: i.does === 'command' ? i.detail : undefined } : { ask: String(o.ask).slice(0, 80) }), answer: ['allow', 'deny'].includes(o.decision) ? o.decision : 'something else', by: by.title, computer: by.computer };
    try { note(data, { ...row, ...(bad ? { refused: bad } : { given: true }) }); } catch (e) { throw new Error(bad || `Nothing was answered: the log of approvals cannot be written there (${e.code || e.message}).`); } if (bad) throw new Error(bad);
    hub.settle(c.id, i.id, { decision: o.decision, by, ...(reason ? { reason } : {}) }, { written: true }); return { chat: c.title, asked: i.title, ai: NAMES[c.provider] };
  }

  function calls(guest, may, me) {
    const all = may.chats === 'full'; const files = l => (Array.isArray(l) ? l : []).map(f => { if (!inside(f?.path, kept)) throw new Error('That file did not arrive on the other computer. Attach it again.'); return { path: f.path, name: String(f.name || path.basename(f.path)).slice(0, 200) }; });
    const theirs = work => far.run(me, work); // marks what is sent: a chat that never asks starts to ask, and Stop finds it
    const here = (id, rel) => { const c = hub.chats.find(c => c.id === id) || hub.projects.find(p => p.id === id); if (!all && (!c || !inside(path.resolve(c.cwd, String(rel || '.')), c.cwd))) throw new Error('That is not in the folder of this chat.'); }; // links may lead out of it
    const pass = (...l) => Object.fromEntries(l.map(n => [n, api[n]])); const refuse = text => { throw new Error(`${text} That is decided on that computer.`); };
    const read = {
      ...pass('items', 'models', 'commands', 'feed', 'brief', 'board'), status: async p => only(await api.status(p), ['signedIn', 'api', 'usage']), refreshUsage: p => api.refreshUsage(p), agents: () => api.agents().map(agent),
      init: () => { const i = api.init(); return { agents: i.agents.map(agent), chats: i.chats, projects: i.projects.map(project), groups: i.groups, settings: { mode: all ? i.settings.mode : 'ask' }, home: i.home }; },
      search: (q, where) => where === 'chats' || all ? api.search(q, where) : { chats: [], earlier: [] }, copyState: id => api.copyState(id), sync: () => false,
      update: (id, p) => { if (Object.keys(p).some(k => k !== 'unread')) refuse('You can only look at the chats there.'); return api.update(id, p); },
    };
    if (reach(may, 'files', 'read')) Object.assign(read, pass('findFile', 'changes'), { dir: (id, rel) => { here(id, rel); return api.dir(id, rel); }, readFile: (id, rel) => { here(id, rel); return api.readFile(id, rel); } }); if (may.chats === 'read') return read;
    const use = {
      ...read, ...pass('compact', 'stop', 'stopProject', 'createGroup', 'updateGroup', 'removeGroup', 'sync'),
      send: (id, text, l) => theirs(() => api.send(id, String(text), files(l))), sendProject: (id, text, l, to) => theirs(() => api.sendProject(id, String(text), files(l), to)), again: id => theirs(() => api.again(id)),
      branch: (id, item) => { const c = api.branch(id, item); return all || SAFE.includes(c.mode) ? c : hub.update(c.id, { mode: 'ask' }); },
      create: o => { const c = api.create(all ? o : only(o, ['ai', 'from', 'projectId'])); return all || SAFE.includes(c.mode) ? c : hub.update(c.id, { mode: 'ask' }); },
      update: (id, p) => { if ('pins' in p) refuse('Accounts are chosen at that computer.'); if (!all) { if ('mode' in p && !SAFE.includes(p.mode)) refuse('Chats there always ask before they change something.'); if ('cwd' in p || 'dirs' in p) refuse('You may not choose folders there.'); if (p.projectId && !('mode' in p)) p = { ...p, mode: hub.chat(id).mode }; } return api.update(id, p); },
      settle: (id, ask, a) => {
        if (a?.decision && a.decision !== 'deny' && hub.items(id).find(i => i.id === ask)?.local) refuse('Changes to the app itself can only be allowed by someone at that computer.'); const who = { via: 'chats window of a paired computer', computer: guest.name }; if (all) return api.settle(id, ask, a && only(a, ['decision', 'answers', 'dismissed']), who); if (a && !a.answers && !a.dismissed && a.decision !== 'deny') refuse('This can only be allowed by someone at that computer.');
        if (a?.answers && !SAFE.includes(hub.chat(id).mode)) refuse('This chat works there without asking, so only someone at that computer can answer it.'); // a chat that asks first can be answered from here
        const answers = Object.fromEntries(Object.entries(a?.answers || {}).map(([k, l]) => [k, (Array.isArray(l) ? l : [l]).map(String)])); return api.settle(id, ask, a?.answers ? { answers } : a ? { decision: 'deny' } : null, who);
      },
      teamProjects: () => hub.projects.map(p => ({ id: p.id, name: p.name, folder: path.basename(p.cwd) })), joinProject: o => joinProject(o || {}, guest, me, all), waiting: o => waiting(o || {}, guest, me), approve: o => approve(o || {}, guest, me), assign: o => theirs(() => assign(o || {}, guest, all, me)), outcome, stopped: o => { if (!me.joined.has(o?.project)) throw new Error('That project is not shared with this computer.'); return hub.crash?.asked(o.project, o) || null; }, projectUsage: o => projectUsage(o || {}, me, all),
      createProject: o => project(api.createProject(only(o, all ? ['name', 'cwd'] : ['name']))), updateProject: (id, p) => project(api.updateProject(id, only(p, all ? ['name', 'collapsed', 'pinned', 'cwd', 'dirs', 'mode'] : ['name', 'collapsed', 'pinned']))),
    };
    if (!all) return use;
    return { ...use, ...pass('remove', 'removeProject', 'setManager', 'addBrief', 'boardEdit', 'boardShare', 'boardDraft', 'setBlocks', 'blockBack', 'blockKeep', 'separate', 'copyCommands', 'setCopyCommands', 'removeCopy', 'undoChange', 'history', 'readHistory', 'bringIn', 'branchEarlier', 'terms', 'termReplay', 'termSize', 'termClose'),
      termOpen: async (...a) => { const t = await api.termOpen(...a); me.terms.add(t.id); if (me.over) hub.terminals.close(t.id); return t; }, termWrite: (id, d) => { if (me.over) return; me.typed.add(id); return api.termWrite(id, d); } };
  }
  // The line of a project is used by chats, the one of the window by a person there. A chat gets the few things its project needs: it reads and stops chats of that project, and answers an approval only through approve, where the switch and what stays with the user are looked at.
  function line(can, team, me) {
    if (!team) return Object.fromEntries(Object.entries(can).filter(([k]) => !TEAM.includes(k))); const its = id => { const c = hub.chats.find(c => c.id === id); if (!c || !me.joined.has(c.projectId)) throw new Error('That chat is not in this project there.'); return id; };
    return { ...only(can, TEAM), items: async id => (await can.items(its(id))).filter(i => ['user', 'assistant', 'peer'].includes(i.kind)).map(i => only(i, ['id', 'kind', 'text', 'fromTitle'])), ...(can.stop ? { stop: id => can.stop(its(id)) } : {}) };
  }
  const event = e => {
    if (!EVENTS.includes(e.type)) return null; if (e.type === 'project') return { ...e, project: project(e.project) }; if (e.type === 'agents') return { ...e, list: e.list.map(agent) };
    if (e.type === 'usage') { const on = hub.providers[e.provider]?.active; return on && e.account !== on ? null : { ...e, account: 'main' }; } return e;
  };
  const quiet = e => ['chat', 'removed', 'project-removed', 'peers'].includes(e.type) || e.type === 'item' && !!(e.item.outcome || e.item.kind === 'peer' && e.item.cancelled); // all that a computer in the same project needs to hear
  function join({ pipe, guest, may, team }) {
    const me = { name: guest.name, guest: guest.id, ask: may.chats !== 'full', over: false, terms: new Set(), typed: new Set(), joined: new Map() }; if (!working.has(guest.id)) working.set(guest.id, new Set()); working.get(guest.id).add(me); const can = line(calls(guest, may, me), team, me); const tell = e => { if (team && !quiet(e) || e.type === 'peers' && !me.joined.has(e.project)) return; const x = event(e); if (x && (may.chats === 'full' || !x.type.startsWith('term'))) pipe.say(x); }; hub.on('event', tell); pipe.on('close', () => hub.off('event', tell));
    pipe.on('message', async m => {
      if (!Number.isInteger(m?.id) || !Array.isArray(m.args)) return; const say = v => pipe.say({ reply: m.id, ...v });
      if (!Object.hasOwn(can, m.name)) return say({ error: 'That is not possible from another computer, or not allowed there.' });
      try { say({ value: await can[m.name](...m.args) }); } catch (e) { say({ error: e.message || String(e), code: e.code }); }
    });
    pipe.say({ hello: { may, names: only(NAMES, Object.keys(hub.providers)) } });
  }
  return { chats: join, media, attach, end, again };
}
module.exports = { chats, EVENTS };
