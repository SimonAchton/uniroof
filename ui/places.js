'use strict';
// Where things are: groups in the chat list, moving chats by menu or by dragging, the folders a chat may use, and the window's own buttons.
const groupOf = c => S.groups.find(g => g.id === (S.chats.get(c.parent) || c).groupId); const inGroup = c => !S.projects.has(c.projectId) && !!groupOf(c);
const placeOf = c => S.projects.get(c.projectId)?.name || groupOf(c)?.name || 'Not in a project or group';
function newGroup(done) { dialogBox('New group', 'A heading in the chat list to keep chats together. For chats that share a folder and work as a team, make a project instead.', '', 'Create', async v => { if (v) { const g = await call('createGroup', v); done?.(g); } }); }
function moveMenu(at, c) {
  const to = p => call('update', c.id, p); const here = S.projects.has(c.projectId) ? c.projectId : inGroup(c) ? c.groupId : null; const list = (head, l, k) => l.length ? [{ head }, ...l.map(x => ({ name: x.name, on: x.id === here, run: () => to({ [k]: x.id }) }))] : [];
  menu(at, [{ name: 'Not in a project or group', on: !here, run: () => to({ projectId: null, groupId: null }) }, ...list('Projects', [...S.projects.values()], 'projectId'), { head: 'Groups' }, ...list('Groups', S.groups, 'groupId').slice(1), { name: 'New group…', run: () => newGroup(g => to({ groupId: g.id })) }]);
}
function groupMenu(e, g) {
  e.preventDefault(); if (can('chats', 'use')) menu(e.currentTarget, [{ name: 'Rename', run: () => dialogBox('Rename group', '', g.name, 'Rename', v => v && call('updateGroup', g.id, { name: v })) }, { name: 'New group…', run: () => newGroup() },
    { name: 'Remove group', note: 'Its chats stay in the list.', bad: true, run: () => call('removeGroup', g.id) }]);
}
function groupRows({ q, row, shown, section, more }) {
  return S.groups.flatMap(g => {
    const kids = [...S.chats.values()].filter(c => inGroup(c) && groupOf(c) === g && shown(c)).sort((a, b) => (b.pinned || 0) - (a.pinned || 0) || b.updatedAt - a.updatedAt); if (q && !kids.length) return [];
    section('Groups'); const shut = g.collapsed && !q; const fold = () => call('updateGroup', g.id, { collapsed: !g.collapsed });
    return [el(`div.row.proj${shut && kids.some(c => c.unread) ? '.unread' : ''}`, { 'data-k': 'g' + g.id, oncontextmenu: e => groupMenu(e, g), ...dropOn({ groupId: g.id }) }, el('button.fold', { 'aria-expanded': String(!shut), 'aria-label': `Chats in ${g.name}`, onclick: fold }, icon('chevron-right')),
      el('button.open', { onclick: fold }, el('span.name', {}, g.name), shut && kids.some(c => c.waiting) ? el('span.tag.need', {}, 'Needs you') : shut && kids.length ? el('span.tag', {}, String(kids.length)) : null), more(g.name, e => groupMenu(e, g))), ...(shut ? [] : kids.map(c => row(c, true)))];
  });
}
// A chat can be dragged onto a project, a group, a chat in one of them, or a heading.
let dragged = null;
function dropOn(to) {
  if (!can('chats', 'use')) return {};
  const off = e => e.currentTarget.classList.remove('drop'); const moves = () => { const c = S.chats.get(dragged); return c && Object.entries(to).some(([k, v]) => (c[k] || null) !== v) ? c : null; };
  return { ondragover: e => { if (!moves()) return; e.preventDefault(); e.currentTarget.classList.add('drop'); }, ondragleave: off, ondrop: e => { off(e); const c = moves(); if (c) { e.preventDefault(); call('update', c.id, to); } } };
}
function dragRow(c) {
  const to = S.projects.has(c.projectId) ? { projectId: c.projectId } : inGroup(c) ? { groupId: groupOf(c).id } : { projectId: null, groupId: null }; if (c.parent || c.role === 'manager' || !can('chats', 'use')) return dropOn(to);
  return { draggable: true, ondragstart: e => { dragged = c.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', c.title); }, ondragend: () => { dragged = null; }, ...dropOn(to) };
}

// --- folders ----------------------------------------------------------------------------------------------------
const base = d => d.split(/[\\/]/).filter(Boolean).pop() || d; const extra = c => [...new Set([...(S.projects.get(c.projectId)?.dirs || []), ...(c.dirs || [])])];
const folderNote = x => { const n = x.id && S.projects.has(x.id) ? (x.dirs || []).length : extra(x).length; return base(x.cwd) + (n ? ` and ${n} more` : ''); };
const started = c => !!(c.session || c.forkFrom || c.busy || c.copyOf || (c.id === S.cur && S.items.length));
// On another computer its folders cannot be browsed from here, so the path is typed.
const chooseFolder = () => !S.far ? call('pickFolder') : new Promise(ok => { let v = null; dialogBox(`Folder on ${S.far.name}`, 'Type the whole path, as it is on that computer.', '', 'Use this folder', t => { v = t || null; }).addEventListener('close', () => setTimeout(() => ok(v))); });
function folderMenu(at, x, isProject) {
  const see = d => S.far ? navigator.clipboard.writeText(d).then(() => toast('Path copied.')) : call('openFolder', d);
  const set = patch => call(isProject ? 'updateProject' : 'update', x.id, patch); const own = x.dirs || []; const shared = isProject ? [] : (S.projects.get(x.projectId)?.dirs || []).filter(d => !own.includes(d)); const fixed = !isProject && started(x);
  const pick = async () => { const f = await chooseFolder(); if (f) { await set({ cwd: f }); if (x.id === owner()) drawPanes(); } };
  menu(at, [{ head: isProject ? 'New chats work in' : 'Works in' }, { name: base(x.cwd), note: x.cwd, run: fixed ? () => see(x.cwd) : pick }, own.length || shared.length ? { head: 'May also use' } : null,
    ...shared.map(d => ({ name: base(d), note: `${d} · from the project`, run: () => see(d) })), ...own.map(d => ({ name: base(d), note: d, run: () => menu(at, [{ head: d }, { name: S.far ? 'Copy the path' : 'Open it', run: () => see(d) }, { name: 'Take away access', bad: true, run: () => set({ dirs: own.filter(o => o !== d) }) }]) })),
    { name: 'Give access to another folder…', note: isProject ? 'For every chat in the project.' : 'It can read and change files there, under the same access mode.', run: async () => { const f = await chooseFolder(); if (f && f !== x.cwd && !own.includes(f)) await set({ dirs: [...own, f] }); } }, S.far ? null : { name: 'Open in Explorer', run: () => call('openFolder', x.cwd) }]);
}
function folderButton(c) {
  const more = extra(c); const title = ['Works in ' + c.cwd, ...more.map(d => 'May also use ' + d)].join('\n');
  return started(c) ? el('button.folders', { title, 'aria-label': 'Folders', onclick: e => folderMenu(e.currentTarget, c) }, icon('folder'), more.length ? '+' + more.length : null) : el('button.folders', { title, onclick: e => folderMenu(e.currentTarget, c) }, 'Folder: ' + base(c.cwd) + (more.length ? ` +${more.length}` : ''));
}

// --- the window ---------------------------------------------------------------------------------------------------
function windowState({ max, flush, full }) {
  document.body.classList.toggle('flush', flush); document.body.classList.toggle('full', full); if (api.mac) return; const b = (name, title, what) => iconBtn(name, title, () => call('window', what), { tabIndex: -1 });
  $('winBtns').replaceChildren(b('minus', 'Minimize', 'min'), b(max ? 'copy' : 'square', max ? 'Restore' : 'Maximize', 'max'), b('x', 'Close', 'close'));
}
