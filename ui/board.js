'use strict';
// The overview of a project: its goal, progress and milestones, to-dos, rules, hard blocks, where things are, what was decided and which chats are on it.
// It shows the files of the project brief (see src/brief.cjs) and edits them line by line. Loaded after projects.js.
const boards = new Map(); const boardOpen = new Map(); let boardAdding = null; let boardSoon = null; let boardStale = false;
const boardShown = () => !!S.proj && S.board === S.proj;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const onDay = d => { const x = new Date(d + 'T12:00'); return x.toLocaleDateString([], { day: 'numeric', month: 'short', ...(x.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) }); };
const withCode = t => t.split(/(`[^`]+`)/).filter(Boolean).map(x => x.length > 2 && x.startsWith('`') && x.endsWith('`') ? el('code', {}, x.slice(1, -1)) : x);
const boardBar = (done, total) => el('span.gauge', {}, el('i', { style: `width:${total ? Math.round(100 * done / total) : 0}%` }));

function boardTabs(p) {
  const s = briefs.get(p.id)?.s; const tab = (on, name, kids, run) => el('button', { role: 'tab', 'aria-selected': String(on), title: name, onclick: run }, ...kids);
  const n = el('div.seg.views', { role: 'tablist', 'aria-label': 'View of the project' }, tab(!boardShown(), 'Messages of this project', ['Messages'], () => setBoard(false)), tab(boardShown() && !S.spend, 'Goal, milestones, to-dos, rules and blocks', s?.total ? ['Overview', boardBar(s.done, s.total), el('span.num', {}, `${s.done}/${s.total}`)] : ['Overview'], () => setBoard(true)), S.far ? '' : tab(spendShown(), 'Tokens and what they would cost, by kind of work', ['Usage'], () => setBoard(true, true)));
  const c = briefs.get(p.id); if (p.brief && (!c || Date.now() - c.t > 4000)) { briefs.set(p.id, { s: c?.s, t: Date.now() }); api.call('brief', p.id).then(s => { const was = briefs.get(p.id)?.s; briefs.set(p.id, { s, t: Date.now() }); if (S.proj === p.id && (was?.done !== s?.done || was?.total !== s?.total)) drawHead(); }, () => {}); }
  return n;
}
function setBoard(on, usage = false) { S.board = on ? S.proj : null; S.spend = usage; show(); if (on) { loadBoard(); $('board').scrollTop = 0; enter($('boardIn')); } }
async function loadBoard() {
  if (spendShown()) return loadSpend();
  const id = S.proj; const p = project(); if (!p) return; if (!p.brief) { boards.set(id, null); return drawBoard(); }
  const b = await api.call('board', id).catch(e => { toast(e.message); return undefined; }); if (b === undefined) return; boards.set(id, b); if (b) briefs.set(id, { s: { dir: b.dir, total: b.total, done: b.done }, t: Date.now() });
  if (S.proj === id) { drawHead(); if (boardShown()) drawBoard(); }
}
// Something in the brief may have changed: a chat ended its turn, or the window came back to the front.
function boardChanged(id) { if (S.proj !== id || !boardShown()) { briefs.delete(id); if (S.proj === id) drawHead(); return; } clearTimeout(boardSoon); boardSoon = setTimeout(loadBoard, 250); }
addEventListener('focus', () => { if (boardShown()) boardChanged(S.proj); }); // the page "Usage" (spend.js) is drawn into the same place

async function boardDo(e) { try { await call('boardEdit', S.proj, e); } finally { await loadBoard(); } }
function drawBoard() {
  const on = boardShown(); for (const id of ['scroll', 'float', 'dock']) $(id).hidden = on; $('board').hidden = !on; if (!on) return; $('board').ariaLabel = spendShown() ? 'Usage of the project' : 'Overview of the project'; if (spendShown()) return drawSpend();
  const a = document.activeElement; if (a?.closest('#board') && a.matches('input') && a.value && !a.disabled) { boardStale = true; return; } // someone is typing here: drawn again when they are done
  boardAdding ||= a?.closest('#board') && a.dataset.add || null; boardStale = false; const p = project(); const b = boards.get(p.id); const edit = can('chats', 'full'); const y = $('board').scrollTop; const add = boardAdding; boardAdding = null;
  $('boardIn').replaceChildren(...some([goalPart(p, b, edit), chatsPart(p), b === undefined && p.brief ? null : b ? [stonesPart(b, edit), todoPart(b, edit)] : startPart(p, edit), b ? rulesPart(b, edit) : null, blocksPart(p, edit), b ? [mapPart(p, b, edit), memoryPart(b), briefPart(p, b, edit)] : null]).flat());
  $('board').scrollTop = y; if (add) $('boardIn').querySelector(`[data-add="${add}"]`)?.focus({ preventScroll: true });
}

// --- pieces of the page -----------------------------------------------------------------------------------------
const part = (name, note, kids, side) => el('section.part', { 'aria-label': name }, el('header', {}, el('h3', {}, name), side || null), note ? el('p.soft', {}, note) : null, ...some(kids));
const boardInput = (key, label, run) => el('form.add', { onsubmit: async e => { e.preventDefault(); const i = e.target.elements[0]; const v = i.value.trim(); if (!v) return; i.disabled = true; boardAdding = key; try { await run(v); } catch { i.disabled = false; i.focus(); } } }, icon('plus'), el('input', { type: 'text', placeholder: label, 'aria-label': label, 'data-add': key, onblur: () => { if (boardStale) setTimeout(drawBoard); } }));
function boardRow(i, file, edit, box) {
  const more = edit ? iconBtn('ellipsis', 'Edit or remove', e => menu(e.currentTarget, [{ name: 'Edit…', run: () => dialogBox('Edit', '', i.text, 'Save', v => v && v !== i.text && boardDo({ do: 'line', file, line: i.line, was: i.raw, text: v })) }, { name: 'Remove', bad: true, run: () => boardDo({ do: 'line', file, line: i.line, was: i.raw, text: null }) }])) : null;
  return el(`li${i.done ? '.done' : ''}`, {}, box ? el('button.tick', { role: 'checkbox', 'aria-checked': String(i.done), 'aria-label': i.text, disabled: !edit, onclick: e => { e.currentTarget.parentNode.classList.toggle('done'); boardDo({ do: 'tick', file, line: i.line, was: i.raw, done: !i.done }); } }, icon(i.done ? 'circle-check' : 'circle')) : el('i.point'), el('span', {}, ...withCode(i.text)), i.done && i.date ? el('time', {}, onDay(i.date)) : null, more);
}
function goalPart(p, b, edit) {
  const change = () => goalBox(b); const pace = b?.pace ? b.pace * 7 : 0;
  return el('section.goal', {}, el('h2', {}, p.name), b ? b.goal ? el('div.words', {}, markdown(b.goal)) : el('p.soft', {}, 'No goal written yet.') : null, b && edit ? el('button.btn', { onclick: change }, b.goal ? 'Edit goal' : 'Write the goal') : null,
    b?.total ? el('div.sum', {}, boardBar(b.done, b.total), el('p.soft', {}, [`${b.done} of ${b.total} pieces done`, pace ? `about ${pace < 1 ? 'one every ' + plural(Math.round(7 / pace), 'day') : plural(Math.round(pace), 'piece') + ' a week'}` : null].filter(Boolean).join(' · '))) : null);
}
function goalBox(b) {
  const t = el('textarea', { value: b.goal, rows: 6, 'aria-label': 'Goal', placeholder: 'What should exist when this is finished, and for whom?' });
  const d = sheet(el('dialog.card.wide', {}, el('h3', {}, 'Goal'), el('p', {}, 'Every chat in this project can read this.'), el('form', { method: 'dialog', onsubmit: () => boardDo({ do: 'goal', was: b.goal, text: t.value }) }, t, el('div.go', {}, el('button.btn.main', { type: 'submit' }, 'Save'), el('button.btn', { type: 'button', onclick: () => d.close() }, 'Cancel'))))); t.focus();
}
function chatsPart(p) {
  const l = everyone(p.id).filter(c => !c.archived && (c.waiting || c.busy)).sort((a, b) => !!b.waiting - !!a.waiting); const rest = members(p.id).filter(c => !c.waiting && !c.busy).length;
  return el('section.part.now', { 'aria-label': 'Chats' }, l.length ? el('div.chips', {}, ...l.map(c => el('button.btn', { onclick: () => open(c.id), title: STATES[stateOf(c)] || '' }, dot(c), c.title, el('span.soft', {}, c.waiting ? 'needs you' : 'working')))) : el('p.soft', {}, rest ? `No chat is working. ${plural(rest, 'chat')} in this project.` : 'No chats in this project yet.'));
}
function stoneWhen(s) {
  const gap = n => plural(Math.abs(n), 'day');
  if (!s.total) return ['No pieces yet', s.target ? `target ${onDay(s.target)}` : ''];
  if (s.reached) return [typeof s.reached === 'string' ? `Reached ${onDay(s.reached)}` : 'Reached', s.target && typeof s.reached === 'string' ? s.late > 0 ? `${gap(s.late)} after the target` : 'on time' : '', 'good'];
  const target = s.target ? s.overdue ? `the target was ${onDay(s.target)}` : `target ${onDay(s.target)}` : '';
  if (s.unsure) return [s.unsure === 'slow' ? 'More than two years away at this pace' : 'Too early to say when', [s.unsure === 'pieces' ? 'needs three finished pieces' : s.unsure === 'days' ? 'needs a few days of work' : '', target].filter(Boolean).join(', '), s.overdue ? 'bad' : ''];
  return [`Expected around ${onDay(s.expected)}`, s.target ? s.overdue ? target : s.late > 0 ? `${gap(s.late)} after the target of ${onDay(s.target)}` : s.late < 0 ? `${gap(s.late)} before the target of ${onDay(s.target)}` : `on the target day` : '', s.late > 0 || s.overdue ? 'bad' : ''];
}
function stoneBox(s) {
  const name = el('input', { type: 'text', value: s?.name || '', required: true, 'aria-label': 'Name', placeholder: 'For example: First version customers can try' }); const target = el('input', { type: 'date', value: s?.target || '', 'aria-label': 'Target day' });
  const d = sheet(el('dialog.card', {}, el('h3', {}, s ? 'Edit milestone' : 'New milestone'), el('form', { method: 'dialog', onsubmit: () => boardDo({ do: 'stone', name: name.value, target: target.value || null, ...(s ? { line: s.line, was: s.raw } : {}) }) }, name, el('label.line', {}, 'Target day, if there is one', target), el('div.go', {}, el('button.btn.main', { type: 'submit' }, s ? 'Save' : 'Add milestone'), el('button.btn', { type: 'button', onclick: () => d.close() }, 'Cancel'))))); name.focus();
}
function stonesPart(b, edit) {
  const next = b.stones.find(s => s.total && !s.reached) || b.stones.find(s => !s.reached); const kept = `${S.proj}/`;
  const list = (items, key, add) => el('ul.rows', {}, ...items.map(i => boardRow(i, 'PROGRESS.md', edit, true)), edit ? el('li.new', {}, boardInput(key, 'Add a piece of work', add)) : null);
  const one = (s, n) => {
    const [when, more, tone] = stoneWhen(s); const id = kept + s.name; const d = el('details.stone', { open: boardOpen.get(id) ?? s === next, ontoggle: e => boardOpen.set(id, e.target.open) },
      el('summary', {}, el(`span.flag${s.reached ? '.good' : ''}`, {}, icon(s.reached ? 'circle-check' : 'flag')), el('span.what', {}, el('b', {}, s.name), el('small', { class: tone || '' }, [when, more].filter(Boolean).join(', '))), s.total ? el('span.much', {}, boardBar(s.done, s.total), `${s.done} of ${s.total}`) : null,
        edit ? iconBtn('ellipsis', `Options for ${s.name}`, e => { e.preventDefault(); menu(e.currentTarget, [{ name: 'Edit…', note: 'Name and target day', run: () => stoneBox(s) }]); }) : null, chev()), list(s.items, `s${n}`, v => boardDo({ do: 'piece', text: v, line: s.line, was: s.raw }))); return d;
  };
  return part('Milestones', b.stones.length ? null : 'A milestone groups pieces of work. Uniroof works out from your pace when it will be reached.', [...b.stones.map(one), b.loose.length || !b.stones.length ? el('div.stone.loose', {}, b.stones.length ? el('b', {}, 'Other work') : null, list(b.loose, 'loose', v => boardDo({ do: 'piece', text: v }))) : null], edit ? el('button.btn', { onclick: () => stoneBox() }, 'Add milestone') : null);
}
function todoPart(b, edit) {
  const open = b.todo.filter(i => !i.done), done = b.todo.filter(i => i.done);
  return part('To-dos', null, [el('ul.rows', {}, ...open.map(i => boardRow(i, 'TODO.md', edit, true)), edit ? el('li.new', {}, boardInput('todo', 'Add a to-do', v => boardDo({ do: 'todo', text: v }))) : open.length ? null : el('li.soft', {}, 'Nothing open.')), done.length ? el('details.olds', { open: boardOpen.get(S.proj + '//done') || false, ontoggle: e => boardOpen.set(S.proj + '//done', e.target.open) }, el('summary', {}, `${done.length} done`, chev()), el('ul.rows', {}, ...done.map(i => boardRow(i, 'TODO.md', edit, true)))) : null]);
}
function rulesPart(b, edit) {
  return part('Rules', 'Chats read these before they start and are told to follow them. To make something impossible, use a block.', [el('ul.rows', {}, ...(b.hub?.rules || []).map(i => boardRow(i, 'HUB.md', edit)), edit ? el('li.new', {}, boardInput('rule', 'Add a rule', v => boardDo({ do: 'rule', text: v }))) : null)]);
}
// Hard blocks: checked before each step, whatever the access mode is (see src/blocks.cjs).
function blocksPart(p, edit) {
  const l = p.blocks || []; const save = async next => { const id = p.id; const got = await call('setBlocks', id, next); S.projects.set(id, { ...S.projects.get(id), blocks: got }); drawBoard(); }; const add = b => save([...l, ...b]);
  const type = () => dialogBox('Block a file or folder', 'Write its path. Chats can read it but not change it, until you choose otherwise.', '', 'Block', v => v && add([{ kind: 'place', place: v }]));
  const adds = e => menu(e.currentTarget, S.far ? [{ name: 'A file or folder…', run: type }, { name: 'A command…', run: command }] : [{ name: 'A folder…', run: async () => { const f = await call('pickFolder', p.cwd); if (f) add([{ kind: 'place', place: f }]); } }, { name: 'Files…', run: async () => { const f = await call('pickFiles', p.cwd); if (f?.length) add(f.map(x => ({ kind: 'place', place: x.path }))); } }, { name: 'A command…', note: 'For example git push', run: command }]);
  const command = () => dialogBox('Block a command', 'Everything that starts with it is blocked too, so “git push” also covers “git push origin main”.', '', 'Block', v => v && add([{ kind: 'command', command: v }]));
  const LEVELS = { read: 'No changes', none: 'No access' }; const set = (b, access) => save(l.map(x => x.id === b.id ? { ...x, access } : x));
  return part('Blocks', l.length ? null : 'Things no chat here can do, not even with full access.', [l.length ? el('ul.rows.blocks', {}, ...l.map(b => el('li', {}, icon('lock'), el('code', {}, b.place ?? b.command), el('span.grow'),
    b.kind === 'command' ? el('span.soft', {}, 'Never runs') : edit ? el('button.level', { 'aria-haspopup': 'menu', onclick: e => menu(e.currentTarget, [{ name: LEVELS.read, note: 'Chats can read it.', on: b.access !== 'none', run: () => set(b, 'read') }, { name: LEVELS.none, note: 'Chats cannot read it either.', on: b.access === 'none', run: () => set(b, 'none') }]) }, LEVELS[b.access] || LEVELS.read, chev()) : el('span.soft', {}, LEVELS[b.access] || LEVELS.read),
    edit ? iconBtn('x', `Lift the block on ${b.place ?? b.command}`, () => save(l.filter(x => x.id !== b.id))) : null))) : null,
  l.length ? el('p.soft.small', {}, 'Checked before every step, in every access mode. A program that a chat starts can still change a file. You are told after the answer and can put the file back. “No access” is not a safe for passwords: a program could still read the file.') : null], edit ? el('button.btn', { 'aria-haspopup': 'menu', onclick: adds }, 'Add block') : null);
}
async function draftHub(p) { const c = await call('boardDraft', p.id); S.chats.set(c.id, c); toast(`“${c.title}” is working on it.`); drawList(); if (boardShown()) drawBoard(); }
function mapPart(p, b, edit) {
  const h = b.hub; const lines = h ? [...h.map, ...h.more] : []; const gone = lines.filter(l => l.gone.length).length; const busy = everyone(p.id).some(c => c.busy && /^(Write|Update) the hub$/.test(c.title)); const none = !h?.map.length;
  const why = none ? 'Where each part of the project is, so that chats go straight to the right file instead of searching. A small model can write the first version for you to correct.' : gone ? `${gone === 1 ? 'One line points' : gone + ' lines point'} to something that no longer exists.` : h.long ? `The page has ${h.lines} lines. Under 80 keeps it quick to read.` : null;
  const row = l => el(`li${l.gone.length ? '.gone' : ''}`, {}, el('i.point'), el('span', {}, ...withCode(l.text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')), l.gone.length ? el('small', {}, `Not found: ${l.gone.join(', ')}`) : null));
  return part('Map', why, [none ? null : el('ul.rows.map', {}, ...h.map.map(row), ...h.more.map(row)), h?.commands.length ? el('details.olds', {}, el('summary', {}, 'Commands', chev()), el('ul.rows.map', {}, ...h.commands.map(l => row({ ...l, gone: [] })))) : null], !edit ? null : busy ? el('span.soft', {}, 'Being written…') : none || gone || h.long ? el('button.btn', { onclick: () => draftHub(p) }, none ? 'Write it for me' : 'Bring it up to date') : null);
}
function memoryPart(b) { return !b.memory.length ? null : part('Latest decisions', null, [el('ul.rows', {}, ...b.memory.map(t => { const [, d, words] = t.match(/^(\d{4}-\d\d-\d\d):?\s+(.+)$/s) || [, null, t]; return el('li', {}, el('i.point'), el('span', {}, ...withCode(words)), d && el('time', {}, onDay(d))); })), b.remembered > b.memory.length ? el('p.soft.small', {}, `${b.remembered - b.memory.length} older ones are in MEMORY.md.`) : null]); }
function briefPart(p, b, edit) {
  const g = b.git; return el('section.part.foot', {}, g && !g.tracked ? el('label.switch', { title: 'Off: git leaves these notes alone, so nobody else gets them.' }, 'Share these notes through git', el('input', { type: 'checkbox', role: 'switch', checked: g.state === 'in', disabled: !edit, onchange: async e => { await call('boardShare', p.id, e.target.checked).catch(() => {}); loadBoard(); } })) : el('span.soft', {}, g ? 'These notes are part of the git project.' : ''), S.far ? null : el('button.btn', { onclick: () => call('openFolder', b.dir) }, 'Open the files'));
}
function startPart(p, edit) {
  return el('section.part.start', {}, el('h3', {}, p.brief ? 'The project brief is gone' : 'Keep track of this project'), el('p.soft', {}, p.brief ? 'Its folder was removed. You can start a new one.' : 'A project brief keeps the goal, milestones, to-dos, rules and decisions in a few short files that you and every chat can read. Chats tick off what they finish, and a map of the project saves them searching.'),
    edit ? el('div.go', {}, el('button.btn.main', { onclick: async () => { await call('addBrief', p.id); briefs.delete(p.id); await loadBoard(); if (P.side) drawSide(); } }, 'Add project brief')) : null);
}
// In the chat: something changed a blocked file anyway. It may also have been the user, so the text only says when.
function drawBlocked(item) {
  const id = item.chatId || S.cur; const n = item.files.length + (item.more || 0); const what = { changed: 'Changed', removed: 'Removed', added: 'Added' }; const done = { back: 'You put it back.', kept: 'You kept the change.' }[item.done];
  const go = f => async e => { const b = [...e.target.parentNode.children]; for (const x of b) x.disabled = true; try { await call(f, id, item.id); } catch { for (const x of b) x.disabled = false; } };
  return el('div.card.blocked', {}, S.proj ? speaker(item) : null, el('h3', {}, icon('lock'), n === 1 ? 'A blocked file changed while this chat was working' : `${n} blocked files changed while this chat was working`), el('ul.rows', {}, ...item.files.slice(0, 12).map(f => el('li', {}, el('code', {}, f.name), el('span.soft', {}, what[f.what] || '')))), n > 12 ? el('p.soft', {}, `and ${n - 12} more`) : null,
    done ? el('p.soft', {}, done) : !can('chats', 'full') ? null : el('div.go', {}, item.back === false ? null : el('button.btn.main', { onclick: go('blockBack') }, 'Put back'), el('button.btn', { onclick: go('blockKeep') }, n === 1 ? 'Keep the change' : 'Keep the changes')));
}
