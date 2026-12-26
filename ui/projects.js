'use strict';
// Projects: the group view, choosing who gets a message, and bringing in chats from the other apps.
// Loaded after app.js, which owns S, el, call, menu, dialogBox and the drawing of single items.
const project = () => S.projects.get(S.proj);
const members = pid => [...S.chats.values()].filter(c => c.projectId === pid && !c.archived && !c.parent).sort((a, b) => (b.role === 'manager') - (a.role === 'manager') || b.updatedAt - a.updatedAt);
const everyone = pid => [...S.chats.values()].filter(c => c.projectId === pid);
const inFeed = i => !i.old && (['user', 'sent', 'ask', 'error', 'blocked', 'picture'].includes(i.kind) || (i.kind === 'assistant' && i.final));

async function openProject(id) {
  S.preview = null; S.cur = null; if (S.board !== id) S.board = null; S.proj = id; S.shown = 150; const items = await call('feed', id); if (S.proj !== id) return; S.items = items;
  api.call('setting', 'last', { project: id }); show(); if (boardShown()) loadBoard();
}
function drawProjectHead() {
  const p = project(); const all = members(p.id); const boss = all.find(c => c.role === 'manager'); const busy = everyone(p.id).some(c => c.busy);
  $('head').className = 'any'; $('head').replaceChildren(...some([
    el('h1', { title: p.name }, p.name), el('span.where', { title: p.cwd }, '\u200e' + p.cwd),
    el('span.grow'), boardTabs(p), busy && can('chats', 'use') ? el('button.btn', { onclick: () => call('stopProject', p.id) }, 'Stop all') : null, can('chats', 'full') ? el('button.btn.addchats', { onclick: () => addChats(p) }, 'Add chats') : null, can('chats', 'use') ? iconBtn('ellipsis', 'Project options', e => projectMenu(e, p)) : null]));
  $('members').replaceChildren(...all.map(c => el('button', { onclick: () => open(c.id), title: [`Open ${c.title}`, STATES[stateOf(c)]].filter(Boolean).join(' · ') }, dot(c), c.title)), ...teamChats(p.id).map(teamMember),
    !can('chats', 'full') ? '' : el('label.switch', { title: 'A chat that splits up your requests, hands the parts to the other chats and helpers, and reports back to you.' }, 'Project manager', el('input', { type: 'checkbox', role: 'switch', checked: !!boss, onchange: e => { if (boss) return call('setManager', p.id, false); if (!all.length) return call('setManager', p.id, true); e.target.checked = false; pickManager(e.target.closest('label'), p); } })));
}
// Who manages the project: a new chat for it, or one that is there already.
function pickManager(at, p) { menu(at, [{ head: 'Project manager' }, { name: 'A new chat', note: 'Starts fresh and gets to know the others', run: () => call('setManager', p.id, true) }, ...members(p.id).slice(0, 12).map(c => ({ name: c.title, note: 'Keeps its history', run: () => makeManager(c) }))]); }
function makeManager(c) {
  const now = members(c.projectId).find(x => x.role === 'manager'); const go = () => call('setManager', c.projectId, c.id).then(() => toast(`${c.title} is now the project manager.`));
  if (!now) return go(); dialogBox(`Make "${c.title}" the project manager?`, `"${now.title}" has that job now. It stays in the project as an ordinary chat.`, null, 'Make project manager', go);
}
const FIND = 'Find the chats I already have that belong to this project, and add the active ones.';
const briefs = new Map(); // how far each project is, from the ticked boxes in its brief: { s: { dir, total, done }, t }
function projectHello(p) {
  return el('div.hello', {}, el('h2', {}, p.name), el('p', {}, 'Write what you need and it goes to the chat that fits, or to a new one. Pick a chat under "To" to message it directly.'), can('chats', 'full') ? el('div.go', {}, el('button.btn.main', { title: 'A chat looks through Claude Code and Codex and shows you what it wants to add', onclick: () => sendToProject(FIND, []) }, 'Find my active chats'), el('button.btn', { onclick: () => addChats(p) }, 'Choose them yourself')) : null);
}
// Who said it, above each answer in the group view. Clicking replies to that chat.
function speaker(item) {
  const c = S.chats.get(item.chatId); if (!c) return null;
  return el(`div.speaker.${item.run?.provider || c.provider || 'any'}`, {}, el('i'), el('button', { onclick: () => open(c.id), title: 'Open this chat' }, c.title), c.parent || !can('chats', 'use') ? null : el('button.reply-to', { onclick: () => setTarget(c.id) }, 'Reply'));
}
function setTarget(id) { S.targets.set(S.proj, id); drawProjectBar(); input.focus(); }
function drawProjectDock() {
  const p = project(); const draft = S.drafts.get(p.id) || { text: '', files: [], quotes: [] }; S.drafts.set(p.id, draft);
  composer(draft, 'any', 'Message the project'); drawProjectBar();
}
// What the chats of a project may do without asking. now: null when they differ.
function projectMode(p) {
  const all = everyone(p.id).filter(c => !c.archived); const set = p.mode || (all.length ? null : S.settings.mode || 'ask'); const now = set || (all.every(c => c.mode === all[0].mode) ? all[0].mode : null);
  const other = now ? all.filter(c => c.mode !== now) : all; return { now: other.length ? null : now, set, other, name: other.length || !now ? 'Mixed access' : MODES[now][0], warn: now === 'full' || all.some(c => c.mode === 'full') };
}
function projectModeMenu(at, p) {
  const m = projectMode(p); const own = m.other.map(c => `${c.title}: ${MODES[c.mode][0]}`);
  menu(at, [{ head: 'Access for every chat in this project' }, ...modeList(m.now, k => call('updateProject', p.id, { mode: k })), own.length ? { head: 'With their own access' } : null, ...own.slice(0, 6).map((n, i) => ({ name: n, note: m.set ? `The project is set to ${MODES[m.set][0]}` : '', run: () => open(m.other[i].id) }))]);
}
function drawProjectBar() {
  const p = project(); if (!p || !bar || !can('chats', 'use')) return; const to = S.chats.get(S.targets.get(p.id)); const all = members(p.id); const target = to && to.projectId === p.id ? to : null;
  input.placeholder = target ? `Message ${target.title}` : 'Message the project'; box.className = `box ${target?.provider || 'any'}`;
  bar.replaceChildren(attachBtn(),
    el('button.to', { title: 'Which chat gets the message', onclick: e => menu(e.currentTarget, [{ name: 'Best fit', note: 'The cheapest model picks the chat, or starts a new one.', on: !target, run: () => setTarget(null) }, ...all.map(c => ({ name: c.title, note: NAMES[c.provider] || '', on: c === target, run: () => setTarget(c.id) }))]) }, 'To: ' + (target ? target.title : 'best fit')),
    can('chats', 'full') ? (m => el(`button.pick-mode${m.warn ? '.warn' : ''}`, { title: 'What the chats of this project may do without asking', onclick: e => projectModeMenu(e.currentTarget, p) }, m.name))(projectMode(p)) : '',
    sendBtn(true));
}
async function sendToProject(text, files) {
  const pid = S.proj; const to = S.targets.get(pid) || null; const name = to && S.chats.get(to)?.projectId === pid ? to : null;
  if (!name) { S.finding++; typing(); toEnd(); }
  try { await call('sendProject', pid, text, files, name); } catch { const d = S.drafts.get(pid); if (d && !d.text) { d.text = text; d.files = files; if (S.proj === pid) drawDock(); } }
  finally { if (!name) S.finding--; if (S.proj === pid) { typing(); toEnd(); } }
}

// How many messages the chats may send each other before they wait for the user.
const peerMax = p => p.peerMax || p.peerHome || 60;
function peerMenu(p) {
  dialogBox('Messages without you', `How many messages the chats of "${p.name}" may send each other, answers included, before they wait for a message from you. Each one uses up your plan. The usual limit is 60; leave it empty to go back to it.`, String(peerMax(p)), 'Save', v => call('setPeerMax', p.id, v ? Number(v) : null).catch(() => {}));
}
function projectMenu(e, p) {
  e.preventDefault(); const at = e.currentTarget; if (!can('chats', 'use')) return; const all = can('chats', 'full');
  menu(at, [
    { name: 'New chat in this project', run: () => create(p.id) }, all ? { name: 'Add chats you already have', run: () => addChats(p) } : null,
    { name: 'Overview', note: p.brief ? 'Goal, milestones, to-dos, rules, blocks' : 'Keep track of it, and set blocks', run: () => S.proj === p.id ? setBoard(true) : (S.board = p.id, openProject(p.id)) },
    all && !S.far ? { name: 'Computers…', note: teamOf(p.id).length ? `This one and ${teamOf(p.id).map(x => x.name).join(', ')}` : 'Work on it with more than one', run: () => teamCard(p) } : null, all ? { name: 'Access…', note: projectMode(p).name, run: () => projectModeMenu(at, p) } : null,
    { name: 'Rename', run: () => dialogBox('Rename project', '', p.name, 'Rename', v => v && call('updateProject', p.id, { name: v })) }, { name: p.pinned ? 'Unpin' : 'Pin to top', run: () => call('updateProject', p.id, { pinned: !p.pinned }) }, all ? { name: 'Folders…', note: folderNote(p), run: () => folderMenu(at, p, true) } : null,
    all && !S.far ? { name: 'Messages without you…', note: `Up to ${peerMax(p)} between its chats${p.peerMax || !p.peerHome ? '' : ', set at your other computer'}`, run: () => peerMenu(p) } : null,
    ...['claude', 'gpt'].filter(many).map(ai => { const pin = accs(ai).find(a => a.id === p.accounts?.[ai])?.id; const set = id => call('updateProject', p.id, { accounts: { ...p.accounts, [ai]: id } });
      return { name: `${NAMES[ai]} account`, note: pin ? accName(ai, pin) : 'Same as everywhere', run: () => menu(at, [{ head: `${NAMES[ai]} account for this project` }, { name: 'Same as everywhere', on: !pin, run: () => set(null) }, ...accs(ai).map(a => ({ name: accName(ai, a.id), on: a.id === pin, run: () => set(a.id) }))]) }; }),
    !all ? null : { name: 'Remove project…', bad: true, run: () => dialogBox(`Remove "${p.name}"?`, 'Its chats are kept and move back to the ordinary list. Files are not touched.', null, 'Remove project', () => call('removeProject', p.id)) },
  ]);
}
function newProject() {
  let cwd = S.home; const name = el('input', { type: 'text', 'aria-label': 'Project name', placeholder: 'Name', required: true });
  const where = el('button.btn.path', { type: 'button', title: cwd, onclick: async () => { const f = await chooseFolder(); if (f) { cwd = f; where.textContent = f; where.title = f; if (!name.value) name.value = f.split(/[\\/]/).filter(Boolean).pop(); } } }, cwd);
  const track = el('input', { type: 'checkbox', role: 'switch', checked: true });
  let mode = S.settings.mode || 'ask'; const may = el('button.btn', { type: 'button', title: 'What its chats may do without asking', onclick: () => menu(may, modeList(mode, k => { mode = k; may.textContent = MODES[k][0]; })) }, MODES[mode][0]);
  const d = sheet(el('dialog.card', {}, el('h3', {}, 'New project'), el('form', { method: 'dialog', onsubmit: async () => {
    let p = await call('createProject', { name: name.value.trim(), ...(can('chats', 'full') ? { cwd } : {}) }); if (can('chats', 'full')) p = await call('updateProject', p.id, { mode }); S.projects.set(p.id, p); S.tab = 'chats'; if (can('chats', 'full') && track.checked) await call('addBrief', p.id).catch(() => {}); openProject(p.id);
  } },
    name, can('chats', 'full') ? [el('label.line', {}, 'Folder its chats work in', where), el('label.line', {}, 'Access of its chats', may), el('label.switch.wide', {}, el('span', {}, 'Keep a project brief', el('small', {}, 'Goal, milestones, to-dos, rules and a map, in a folder “project-brief”. Git leaves it alone.')), track)] : null, el('div.go', {}, el('button.btn.main', { type: 'submit' }, 'Create project'), el('button.btn', { type: 'button', onclick: () => d.close() }, 'Cancel')))));
  name.focus();
}

// A checklist of loose chats here plus everything found in the Claude and ChatGPT/Codex apps.
async function addChats(p) {
  const picked = new Map(); let rows = null; const list = el('div.pick'); const add = el('button.btn.main', { type: 'button', disabled: true }, 'Add'); const status = el('p.soft', {}, '');
  const find = el('input', { type: 'search', placeholder: 'Search by title or folder', 'aria-label': 'Search chats to add', oninput: () => draw() }); const how = v => d.querySelector('[name=how]:checked').value === v;
  const same = h => p.cwd !== S.home && (h.cwd || '').toLowerCase().startsWith(p.cwd.toLowerCase());
  const d = sheet(el('dialog.card.wide', {}, el('h3', {}, `Add chats to ${p.name}`), find, list,
    el('fieldset.how', {}, el('legend', {}, 'Chats from the other apps'),
      el('label.opt', {}, el('input', { type: 'radio', name: 'how', value: 'copy', checked: true }), el('span', {}, 'Import a copy', el('small', {}, 'The original stays as it is.'))),
      el('label.opt', {}, el('input', { type: 'radio', name: 'how', value: 'link' }), el('span', {}, 'Link the original', el('small', {}, 'One shared conversation that also grows in the other app. Avoid running it in both at the same time.')))),
    status, el('div.go', {}, add, el('button.btn', { type: 'button', onclick: () => d.close() }, 'Cancel'))));
  const count = () => { add.disabled = !picked.size; add.textContent = picked.size ? `Add ${picked.size} chat${picked.size > 1 ? 's' : ''}` : 'Add'; };
  const row = h => el(`label.opt.${h.provider || 'any'}`, { title: h.cwd || '' }, el('input', { type: 'checkbox', checked: picked.has(h.id), onchange: e => { if (e.target.checked) picked.set(h.id, h); else picked.delete(h.id); count(); } }), el('i'), el('span.name', {}, h.title), el('small', {}, (h.cwd || '').split(/[\\/]/).filter(Boolean).pop() || ''));
  function draw() {
    const q = find.value.trim().toLowerCase(); const hit = h => !q || h.title.toLowerCase().includes(q) || (h.cwd || '').toLowerCase().includes(q); const out = []; const part = (t, l) => { if (!l.length) return; const all = l.slice(0, 150); const on = all.every(h => picked.has(h.id)); out.push(el('h2.pick-head', {}, t, el('button', { type: 'button', onclick: () => { for (const h of all) if (on) picked.delete(h.id); else picked.set(h.id, h); count(); draw(); } }, on ? 'Select none' : 'Select all')), ...all.map(row)); };
    part('In Uniroof', [...S.chats.values()].filter(c => !c.projectId && !c.parent && !c.archived && (c.session || c.forkFrom)).filter(hit).map(c => ({ ...c, here: true })));
    if (!rows) out.push(el('p.empty', {}, 'Looking for your Claude Code and Codex chats…')); else { const l = rows.filter(hit); part('From the project folder', l.filter(same)); part('Other folders', l.filter(h => !same(h))); if (!out.length) out.push(el('p.empty', {}, 'Nothing found.')); }
    list.replaceChildren(...out);
  }
  add.onclick = async () => {
    add.disabled = true; let n = 0; const bad = [];
    for (const h of picked.values()) { status.textContent = `Adding ${++n} of ${picked.size}…`; try { if (h.here) await api.call('update', h.id, { projectId: p.id }); else await api.call('bringIn', { provider: h.provider, id: h.id, title: h.title, cwd: h.cwd, updatedAt: h.updatedAt }, how('link'), p.id); } catch (e) { bad.push(`${h.title}: ${e.message}`); } }
    S.earlier = null; d.close(); toast(bad.length ? `Could not add ${bad.length}: ${bad[0]}` : `Added ${picked.size}.`); if (S.proj === p.id) openProject(p.id);
  };
  find.focus(); draw(); const r = S.earlier || await call('history').catch(() => ({ rows: [], errors: [] })); S.earlier = r; rows = r.rows; if (r.errors.length) status.textContent = r.errors.join(' '); if (d.isConnected) draw();
}
