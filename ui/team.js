'use strict';
// One project across several computers: what each is for, and the project's chats on the other ones.
S.team = {}; let teamDraw = null;
const teamOf = pid => S.team[pid] || [];
const teamChats = pid => teamOf(pid).flatMap(x => x.chats.map(c => ({ ...c, unread: false, on: x.name, away: !x.online })));
const teamChat = id => String(id).includes('@') ? Object.keys(S.team).flatMap(teamChats).find(c => c.id === id) : null;
const teamOpen = c => call('openChats', c.computer, c.there);
const teamTitle = c => [`Open ${c.title} on ${c.on}`, c.away ? 'cannot be reached now' : STATES[stateOf(c)]].filter(Boolean).join(' · ');
function learnTeam(s) { S.team = s; drawList(); drawWaits(); if (S.proj) drawHead(); for (const a of document.querySelectorAll('.chatlink')) { const c = teamChat(a.dataset.chat); if (c) { a.title = teamTitle(c); a.querySelector('.dot').replaceWith(dot(c)); } } teamDraw?.(); }
const teamRow = c => el(`div.row.${who(c)}.child.there${c.away ? '.away' : ''}`, { 'data-k': c.id, 'data-s': stateOf(c) }, el('button.open', { onclick: () => teamOpen(c), title: teamTitle(c) }, dot(c), el('span.name', {}, c.title), el('span.tag', {}, icon('monitor'), c.on)));
const teamMember = c => el('button', { onclick: () => teamOpen(c), title: teamTitle(c) }, dot(c), c.title, el('span.soft', {}, c.on));
function teamStatus(x) {
  if (!x.online) return x.error ? `Cannot be used now: ${x.error}` : 'Connecting…'; if (x.error) return x.error; const n = x.chats.length;
  return [x.may === 'full' ? 'Connected' : 'Connected. Chats there wait for approvals on that computer', x.own ? 'uses its own copy of the files' : null, n ? `${n} chat${n > 1 ? 's' : ''}` : null].filter(Boolean).join(' · ');
}
function teamCard(p) {
  const body = el('div.pcs'); const typing = () => body.contains(document.activeElement) && document.activeElement.tagName === 'INPUT';
  const use = (id, name, v) => el('input', { type: 'text', value: v || '', placeholder: id ? 'What it is for, e.g. animation and posing' : 'What it is for, e.g. game assets and 3D', maxLength: 200, 'aria-label': `What ${name} is for`, onchange: e => call('teamUse', p.id, id, e.target.value).catch(() => {}), onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }, onblur: () => setTimeout(draw) });
  const add = (at, c) => menu(at, [{ head: `Files on ${c.name}` }, { name: 'Copy what each task needs', note: 'Into its shared folder. Results come back here', run: () => call('teamAdd', p.id, { id: c.id }) },
    { name: 'It has the project already…', note: 'Such as a Git copy. Nothing is copied', run: async () => { const l = await call('teamProjects', c.id); if (!l.length) return toast(`Create the project in Uniroof on ${c.name} first.`); menu(body.querySelector(`[data-add="${c.id}"]`) || at, [{ head: `Which project on ${c.name}?` }, ...l.map(x => ({ name: x.name, note: x.folder, run: () => call('teamAdd', p.id, { id: c.id, project: x.id }) }))]); } }]);
  const draw = () => {
    if (typing()) return; const l = teamOf(p.id); const now = S.projects.get(p.id); if (!now) return d.close(); const rest = S.computers.list.filter(c => !l.some(x => x.id === c.id)); const at = body.scrollTop;
    body.replaceChildren(...some([el('div.arow', {}, icon('monitor'), el('div', {}, el('b', {}, 'This computer'), use(null, 'this computer', now.team?.here))),
      ...l.map(x => el(`div.arow${x.online ? '' : '.missing'}`, {}, icon('monitor'), el('div', {}, el('b', {}, x.name), el('small', {}, teamStatus(x)), use(x.id, x.name, x.use), ...x.jobs.map(j => el('small', {}, `${j.state === 'working' ? 'Working on' : 'Getting files for'} “${j.title}”`))),
        el('button.btn', { title: `Its chats, from here`, onclick: () => call('openChats', x.id) }, 'Chats'), iconBtn('x', `Take ${x.name} out of this project`, () => dialogBox(`Take "${x.name}" out of this project?`, 'Its chats and files stay on that computer. Nothing more is sent there.', null, 'Take out', () => call('teamDrop', p.id, x.id))))),
      rest.length ? el('h4', {}, 'Add a computer') : null, ...rest.map(c => el('div.arow', {}, icon('monitor'), el('div', {}, el('b', {}, c.name), el('small', {}, pcAbout(c))), el('button.btn.main', { 'aria-haspopup': 'menu', 'data-add': c.id, onclick: e => add(e.currentTarget, c) }, 'Add'))),
      el('div.pcgo', {}, el('button.btn', { onclick: () => computersCard() }, S.computers.list.length ? 'All computers…' : 'Pair a computer…'))])); body.scrollTop = at;
  };
  const d = sheet(el('dialog.card.wide', {}, el('h3', {}, `Computers for ${p.name}`), el('p', {}, 'The chats of this project can give work to the computers you add, and copy project files there and back, without asking you each time. What is allowed on each computer is decided there, and each uses its own sign-ins.'), body, el('div.go', {}, el('button.btn.main', { type: 'button', autofocus: true, onclick: () => d.close() }, 'Done'))));
  teamDraw = draw; d.addEventListener('close', () => { if (teamDraw === draw) teamDraw = null; }); draw(); call('computersLook').catch(() => {});
}
api.call('team').then(learnTeam).catch(() => {});
