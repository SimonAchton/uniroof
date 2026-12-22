'use strict';
// Projects: the group view, choosing who gets a message, and bringing in chats from the other apps.
// Loaded after app.js, which owns S, el, call, menu, dialogBox and the drawing of single items.
const project = () => S.projects.get(S.proj);
const members = pid => [...S.chats.values()].filter(c => c.projectId === pid && !c.archived && !c.parent).sort((a, b) => (b.role === 'manager') - (a.role === 'manager') || b.updatedAt - a.updatedAt);
const everyone = pid => [...S.chats.values()].filter(c => c.projectId === pid);
const inFeed = i => !i.old && (['user', 'sent', 'ask', 'error'].includes(i.kind) || (i.kind === 'assistant' && i.final));

async function openProject(id) {
  S.preview = null; S.cur = null; S.proj = id; S.shown = 150; const items = await call('feed', id); if (S.proj !== id) return; S.items = items;
  api.call('setting', 'last', { project: id }); show();
}
function drawProjectHead() {
  const p = project(); const all = members(p.id); const boss = all.find(c => c.role === 'manager'); const busy = everyone(p.id).some(c => c.busy);
  $('head').className = 'any'; $('head').replaceChildren(...some([
    el('h1', { title: p.name }, p.name), el('span.where', { title: p.cwd }, '\u200e' + p.cwd),
    el('span.grow'), p.brief ? briefChip(p) : null, busy && can('chats', 'use') ? el('button.btn', { onclick: () => call('stopProject', p.id) }, 'Stop all') : null, can('chats', 'full') ? el('button.btn', { onclick: () => addChats(p) }, 'Add chats') : null, can('chats', 'use') ? iconBtn('ellipsis', 'Project options', e => projectMenu(e, p)) : null]));
  $('members').replaceChildren(...all.map(c => el('button', { onclick: () => open(c.id), title: [`Open ${c.title}`, STATES[stateOf(c)]].filter(Boolean).join(' · ') }, dot(c), c.title)),
    !can('chats', 'full') ? '' : el('label.switch', { title: 'A chat that splits up your requests, hands the parts to the other chats and helpers, and reports back to you.' }, 'Project manager', el('input', { type: 'checkbox', role: 'switch', checked: !!boss, onchange: () => call('setManager', p.id, !boss) })));
}
// How far the project is, from the ticked boxes in its brief's PROGRESS.md. Read again at most every few seconds.
const briefs = new Map();
function briefChip(p) {
  const b = el('button.brief', { title: 'Project brief: plan, progress, to-dos and memory.' + (S.far ? '' : ' Click to open its folder.') }); const show = s => { if (!s) return b.replaceChildren(); if (!S.far) b.onclick = () => call('openFolder', s.dir); b.replaceChildren(el('span.bar', {}, el('i', { style: `width:${s.total ? Math.round(100 * s.done / s.total) : 0}%` })), s.total ? `${s.done} of ${s.total} done` : 'Brief'); };
  const c = briefs.get(p.id); if (c) show(c.s); if (!c || Date.now() - c.t > 4000) { briefs.set(p.id, { s: c?.s, t: Date.now() }); api.call('brief', p.id).then(s => { briefs.set(p.id, { s, t: Date.now() }); show(s); }, () => {}); }
  return b;
}
function projectHello(p) {
  return el('div.hello', {}, el('h2', {}, p.name), el('p', {}, 'Write what you need and it goes to the chat that fits, or to a new one. Pick a chat under "To" to message it directly.'), can('chats', 'full') ? el('div.go', {}, el('button.btn', { onclick: () => addChats(p) }, 'Add chats you already have')) : null);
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
function drawProjectBar() {
  const p = project(); if (!p || !bar || !can('chats', 'use')) return; const to = S.chats.get(S.targets.get(p.id)); const all = members(p.id); const target = to && to.projectId === p.id ? to : null;
  input.placeholder = target ? `Message ${target.title}` : 'Message the project'; box.className = `box ${target?.provider || 'any'}`;
  bar.replaceChildren(attachBtn(),
    el('button.to', { title: 'Which chat gets the message', onclick: e => menu(e.currentTarget, [{ name: 'Best fit', note: 'The cheapest model picks the chat, or starts a new one.', on: !target, run: () => setTarget(null) }, ...all.map(c => ({ name: c.title, note: NAMES[c.provider] || '', on: c === target, run: () => setTarget(c.id) }))]) }, 'To: ' + (target ? target.title : 'best fit')),
    sendBtn(true));
}
async function sendToProject(text, files) {
  const pid = S.proj; const to = S.targets.get(pid) || null; const name = to && S.chats.get(to)?.projectId === pid ? to : null;
  if (!name) { S.finding++; typing(); toEnd(); }
  try { await call('sendProject', pid, text, files, name); } catch { const d = S.drafts.get(pid); if (d && !d.text) { d.text = text; d.files = files; if (S.proj === pid) drawDock(); } }
  finally { if (!name) S.finding--; if (S.proj === pid) { typing(); toEnd(); } }
}

function projectMenu(e, p) {
  e.preventDefault(); const at = e.currentTarget; if (!can('chats', 'use')) return; const all = can('chats', 'full');
  menu(at, [
    { name: 'New chat in this project', run: () => create(p.id) }, all ? { name: 'Add chats you already have', run: () => addChats(p) } : null,
    !all || p.brief && S.far ? null : p.brief ? { name: 'Open project brief', run: () => api.call('brief', p.id).then(s => s && call('openFolder', s.dir)) } : { name: 'Add project brief', note: 'Plan, progress, to-dos, memory', run: async () => { await call('addBrief', p.id); briefs.delete(p.id); if (P.side) drawSide(); } },
    { name: 'Rename', run: () => dialogBox('Rename project', '', p.name, 'Rename', v => v && call('updateProject', p.id, { name: v })) }, { name: p.pinned ? 'Unpin' : 'Pin to top', run: () => call('updateProject', p.id, { pinned: !p.pinned }) }, all ? { name: 'Folders…', note: folderNote(p), run: () => folderMenu(at, p, true) } : null,
    ...['claude', 'gpt'].filter(many).map(ai => { const pin = accs(ai).find(a => a.id === p.accounts?.[ai])?.id; const set = id => call('updateProject', p.id, { accounts: { ...p.accounts, [ai]: id } });
      return { name: `${NAMES[ai]} account`, note: pin ? accName(ai, pin) : 'Same as everywhere', run: () => menu(at, [{ head: `${NAMES[ai]} account for this project` }, { name: 'Same as everywhere', on: !pin, run: () => set(null) }, ...accs(ai).map(a => ({ name: accName(ai, a.id), on: a.id === pin, run: () => set(a.id) }))]) }; }),
    !all ? null : { name: 'Remove project…', bad: true, run: () => dialogBox(`Remove "${p.name}"?`, 'Its chats are kept and move back to the ordinary list. Files are not touched.', null, 'Remove project', () => call('removeProject', p.id)) },
  ]);
}
function newProject() {
  let cwd = S.home; const name = el('input', { type: 'text', 'aria-label': 'Project name', placeholder: 'Name', required: true });
  const where = el('button.btn.path', { type: 'button', title: cwd, onclick: async () => { const f = await chooseFolder(); if (f) { cwd = f; where.textContent = f; where.title = f; if (!name.value) name.value = f.split(/[\\/]/).filter(Boolean).pop(); } } }, cwd);
  const d = sheet(el('dialog.card', {}, el('h3', {}, 'New project'), el('form', { method: 'dialog', onsubmit: async () => { const p = await call('createProject', { name: name.value.trim(), ...(can('chats', 'full') ? { cwd } : {}) }); S.projects.set(p.id, p); S.tab = 'chats'; openProject(p.id); } },
    name, can('chats', 'full') ? el('label.line', {}, 'Folder its chats work in', where) : null, el('div.go', {}, el('button.btn.main', { type: 'submit' }, 'Create project'), el('button.btn', { type: 'button', onclick: () => d.close() }, 'Cancel')))));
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
    const q = find.value.trim().toLowerCase(); const hit = h => !q || h.title.toLowerCase().includes(q) || (h.cwd || '').toLowerCase().includes(q); const out = []; const part = (t, l) => { if (l.length) out.push(el('h2', {}, t), ...l.slice(0, 150).map(row)); };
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
