'use strict';
// The user's other computers: pairing, what each may be used for, and the sign that shows when this one is being used.
S.computers = { list: [], host: { guests: [], running: [], addresses: [] } }; let pcDraw = null; let pcNear = null;
const PC_ALONE = 'curl -fsSL https://raw.githubusercontent.com/SimonAchton/uniroof/master/src/computer.cjs -o uniroof-computer.cjs && node uniroof-computer.cjs';
// What another computer may do on this one. Decided here only, for each paired computer.
const PC_LEVELS = {
  watch: ['Look only', 'Sees files, chats and the screen. Changes nothing.', { files: 'read', run: 'off', chats: 'read', screen: 'see' }],
  chats: ['Chats only', 'Uses the chats here, and reads files. No commands, no screen.', { files: 'read', run: 'off', chats: 'use', screen: 'off' }],
  ask: ['Ask here first', 'Uses the chats and files and sees the screen. Each command waits for your yes here.', { files: 'write', run: 'ask', chats: 'use', screen: 'see' }],
  full: ['Full control', 'Like sitting at this computer: nothing is asked, mouse and keyboard included.', { files: 'write', run: 'on', chats: 'full', screen: 'use' }],
};
const pcLevel = may => Object.values(PC_LEVELS).find(([, , v]) => Object.keys(v).every(k => v[k] === may?.[k]))?.[0] || 'Custom';
function learnComputers(s) { S.computers = s; pcDraw?.(); pcSign(); pcAsk(); }
function pcSign() { // always visible while another computer does something here
  const h = S.computers.host; const views = h.views || []; const x = $('inuse'); x.hidden = !h.running.length && !views.length; if (x.hidden) return;
  const names = [...new Set([...views.map(v => v.name), ...h.running.map(j => j.by || 'Another computer')])]; const has = k => views.some(v => v.kind === k);
  const does = [has('control') ? 'Controls the screen' : has('screen') ? 'Sees the screen' : null, has('chats') ? 'has the chats open' : has('team') ? 'works on a project with it' : null, h.running.length > 1 ? `${h.running.length} commands` : h.running.length ? plainLine(h.running[0].command) : null].filter(Boolean).join(' · ');
  x.replaceChildren(icon('monitor'), el('span', {}, el('b', {}, `${names.join(' and ')} ${names.length > 1 ? 'are' : 'is'} using this computer`), el('small', {}, does[0].toUpperCase() === does[0] || !views.length ? does : does[0].toUpperCase() + does.slice(1))), el('button.btn', { title: 'Ends everything at once and keeps them out until you allow it again', onclick: () => call('hostStop') }, 'Stop'));
}
// A command from a computer that has to ask: shown word for word, one at a time, and gone again when it is answered or given up.
function pcAsk() {
  const l = S.computers.host.asking || []; const now = $('pcask'); if (now && l.some(a => a.id === now.dataset.job)) return; now?.close(); if (now) now.id = ''; const a = l[0]; if (!a) return;
  const g = S.computers.host.guests.find(x => x.id === a.guest); const answer = (yes, always) => { d.close(); call('hostAnswer', a.id, yes, always).catch(() => {}); };
  const d = sheet(el('dialog.card', { id: 'pcask', 'data-job': a.id }, el('h3', {}, `${a.name} wants to run a command here`), el('pre', { tabIndex: 0 }, a.command), el('p', {}, `It runs in ${a.folder}, with your rights.`),
    el('div.go', {}, el('button.btn.main', { type: 'button', onclick: () => answer(true) }, 'Allow once'), g?.may.files === 'write' ? el('button.btn', { type: 'button', onclick: () => answer(true, true) }, 'Always allow') : null, el('button.btn', { type: 'button', autofocus: true, onclick: () => answer(false) }, 'Don’t allow'))));
  d.addEventListener('cancel', () => answer(false));
}
// Off until someone at this computer turns it on; no chat and no other computer can.
function pcApprove(g, draw) {
  const name = `Project manager on ${g.name} may answer approvals here`; const turn = async on => { try { await call('hostApprove', g.id, on); } catch { /* told */ } draw(); };
  return el('div.arow', {}, icon('shield-check'), el('div', {}, el('b', {}, name), el('small', {}, 'Only for chats of its own project: allow once, or decline. Sign-ins, payments, administrator rights, security settings and questions stay with you.')),
    el('label.switch', {}, el('input', { type: 'checkbox', checked: g.approve, 'aria-label': name, onchange: e => { if (!e.target.checked) return turn(false); e.target.checked = false; dialogBox('Let the project manager answer approvals?', `When a chat of a project shared with ${g.name} waits here for a permission, the project manager chat there can allow that one step without you. Uniroof keeps back what it recognises as a sign-in, a payment, administrator rights or a security setting, but it cannot see into a script that is started. Each answer is shown in the chat and written to approvals.log. You can still answer first.`, null, 'Turn on', () => turn(true)); } })));
}
function pcGuestMenu(e, g) {
  const at = e.currentTarget; const now = pcLevel(g.may);
  menu(at, [{ head: `What ${g.name} may do here` }, ...Object.entries(PC_LEVELS).map(([k, [name, note]]) => ({ name, note, on: name === now, run: () => k === 'full' && now !== name ? dialogBox('Give full control?', `${g.name} can then do everything here that you can, without asking: run commands, change files, use the mouse and keyboard, and let chats work with bypassed permissions.`, null, 'Give full control', () => call('hostLevel', g.id, k)) : call('hostLevel', g.id, k) })),
    { name: 'Custom…', on: now === 'Custom', run: () => pcCustom(g) }, { name: 'Remove…', bad: true, run: () => dialogBox(`Remove "${g.name}"?`, 'It can no longer use this computer. To come back it needs a new code.', null, 'Remove', () => call('hostRemove', g.id)) }]);
}
function pcCustom(g) {
  const v = { ...g.may }; const parts = [['files', 'Shared folder', [['off', 'Off'], ['read', 'Read'], ['write', 'Read and write']]], ['run', 'Commands', [['off', 'Off'], ['ask', 'Ask here first'], ['on', 'Allow']]], ['chats', 'Chats', [['off', 'Off'], ['read', 'Look'], ['use', 'Use, always asks'], ['full', 'Full']]], ['screen', 'Screen', [['off', 'Off'], ['see', 'See'], ['use', 'See and control']]]];
  const note = el('p.soft'); const box = el('div.pcset'); const fill = () => {
    if (v.run === 'on' && v.files !== 'write') v.run = 'ask'; if (v.chats === 'full' && v.run !== 'on') v.chats = 'use'; // the same rules the engine applies
    box.replaceChildren(...parts.map(([k, name, l]) => el('div', {}, el('span', {}, name), el('div.seg', { role: 'radiogroup', 'aria-label': name }, l.map(([x, n]) => el('button', { type: 'button', role: 'radio', 'aria-checked': String(v[k] === x), onclick: () => { v[k] = x; if (k === 'chats' && x === 'full') { v.run = 'on'; v.files = 'write'; } if (k === 'run' && x === 'on') v.files = 'write'; fill(); } }, n))))));
    note.textContent = v.screen === 'use' ? 'With the mouse and keyboard it can do everything you can here, whatever the other choices say.' : v.chats === 'full' ? 'Chats can then run with bypassed permissions, and folders and terminals open up.' : v.chats === 'use' ? 'Chats started from there ask before they change something, and only you can say yes, here.' : '\u00a0';
  };
  const d = sheet(el('dialog.card.wide', {}, el('h3', {}, `What ${g.name} may do here`), box, note, el('div.go', {}, el('button.btn.main', { type: 'button', autofocus: true, onclick: () => { d.close(); call('hostLevel', g.id, v); } }, 'Save'), el('button.btn', { type: 'button', onclick: () => d.close() }, 'Cancel')))); fill();
}
const pcParts = m => [m.files !== 'off' && (m.files === 'write' ? 'Files' : 'Files read-only'), m.run !== 'off' && (m.run === 'on' ? 'commands' : 'commands after your yes'), m.chats !== 'off' && ({ read: 'chats to look at', use: 'chats', full: 'chats with full access' })[m.chats], m.screen !== 'off' && (m.screen === 'use' ? 'screen control' : 'screen to look at')].filter(Boolean).join(', ') || 'Nothing';
const pcAbout = c => !c.info ? c.online === false ? 'Cannot be reached' : 'Checking…' : [c.online ? null : 'Cannot be reached now', c.info.system, c.info.cpu, c.info.gpu, `${c.info.memoryGB} GB memory`].filter(Boolean).join(' · ');
function pcPair(found) {
  const at = found ? null : el('input', { type: 'text', placeholder: 'Address shown there, e.g. 192.168.1.20', 'aria-label': 'Address' }); const code = el('input.code', { type: 'text', placeholder: 'Code', maxLength: 9, autocomplete: 'off', spellcheck: false, 'aria-label': 'Code' }); const bad = el('p.error', { hidden: true, role: 'alert' }); const go = el('button.btn.main', { type: 'submit' }, 'Pair');
  const d = sheet(el('dialog.card', {}, el('h3', {}, found ? `Pair with ${found.name}` : 'Pair by address'), el('p', {}, 'Type the code shown on that computer. What this computer may do there is decided on that one.'),
    el('form', { onsubmit: async e => { e.preventDefault(); go.disabled = true; bad.hidden = true; const r = await api.call('computerPair', found ? { address: found.address, port: found.port } : { address: at.value }, code.value).then(() => null, x => x); go.disabled = false; if (r) { bad.textContent = r.message; bad.hidden = false; code.select(); return; } d.close(); toast('Paired.'); pcLook(); } }, at, code, bad,
      el('div.go', {}, go, el('button.btn', { type: 'button', onclick: () => d.close() }, 'Cancel'))))); (at || code).focus();
}
function pcLook() { call('computersLook').catch(() => {}); api.call('computersAround').then(l => { pcNear = l; pcDraw?.(); }).catch(() => { pcNear = []; pcDraw?.(); }); }
function computersCard() {
  const body = el('div.pcs'); let turning = false;
  const row = c => el(`div.arow${c.online === false ? '.missing' : ''}`, {}, icon('monitor'), el('div', {}, el('b', {}, c.name), el('small', {}, pcAbout(c)), c.info?.may ? el('small', {}, `Allowed there: ${pcLevel(c.info.may).toLowerCase()}`) : null, ...c.jobs.map(j => el('span.pcjob', {}, el('code', { title: j.note }, plainLine(j.command)), j.note ? el('small', {}, j.note) : null, el('button.btn', { onclick: () => call('computerStop', c.id, j.id) }, 'Stop')))),
    c.online && c.info?.can?.chats && c.info.may.chats !== 'off' ? el('button.btn', { title: `Use the chats on ${c.name} from here`, onclick: () => call('openChats', c.id) }, 'Chats') : null, c.online && c.info?.can?.screen && c.info.may.screen !== 'off' ? el('button.btn', { title: c.info.may.screen === 'use' && c.info.can.control ? `See and control the screen of ${c.name}` : `See the screen of ${c.name}`, onclick: () => call('openScreen', c.id) }, 'Screen') : null,
    el('button.btn', { 'aria-haspopup': 'menu', title: 'What chats may do there without asking you', onclick: e => menu(e.currentTarget, [{ head: 'When chats use it' }, { name: 'Ask before each action', note: 'Every command, copy and screen picture', on: c.trust !== 'always', run: () => call('computerSet', c.id, { trust: 'ask' }) }, { name: 'Never ask', note: 'Chats do whatever that computer allows', on: c.trust === 'always', run: () => call('computerSet', c.id, { trust: 'always' }) }, { name: 'Rename', run: () => dialogBox('Rename computer', 'Chats use this name too.', c.name, 'Rename', v => call('computerSet', c.id, { name: v })) }, { name: 'Remove…', bad: true, run: () => dialogBox(`Remove "${c.name}"?`, 'Both computers forget each other. Files copied there stay.', null, 'Remove computer', () => call('computerRemove', c.id)) }]) }, c.trust === 'always' ? 'Never asks' : 'Asks first', chev()));
  const near = x => el('div.arow', {}, icon('monitor'), el('div', {}, el('b', {}, x.name), el('small', {}, x.open ? 'Shows a code now' : 'Nearby. Ask it for a new code first.')), el('button.btn.main', { onclick: () => pcPair(x) }, 'Pair'));
  const draw = () => {
    const { list, host: h, trouble } = S.computers; const at = body.scrollTop; body.replaceChildren(...[
      trouble ? el('p.soft', { role: 'alert' }, trouble) : null, el('h4', {}, 'Your other computers'), ...list.map(row), ...(pcNear || []).map(near), list.length || pcNear?.length ? null : el('p.soft', {}, pcNear ? 'None found on this network yet.' : 'Looking on your network…'),
      el('div.pcgo', {}, el('button.btn', { onclick: () => { pcNear = null; draw(); pcLook(); } }, 'Look again'), el('button.btn', { onclick: () => pcPair() }, 'Pair by address…')),
      el('details.pcmac', {}, el('summary', {}, 'A Mac, or a computer without Uniroof', chev()), el('p', {}, 'It needs Node.js. Run this in its Terminal and leave the window open; it shows the code:'), el('pre', {}, PC_ALONE), el('button.btn', { onclick: () => navigator.clipboard.writeText(PC_ALONE).then(() => toast('Copied.')) }, 'Copy')),
      list.length ? el('div.arow', {}, icon('square-terminal'), el('div', {}, el('b', {}, 'Commands go on when Uniroof closes'), el('small', {}, S.computers.goOn ? 'What chats started there runs on, and the results arrive after the next start here.' : 'Closing Uniroof here ends what chats started there.')),
        el('label.switch', {}, el('input', { type: 'checkbox', checked: S.computers.goOn, 'aria-label': 'Commands go on when Uniroof closes', onchange: e => call('computersGoOn', e.target.checked).catch(() => {}) }))) : null,
      el('h4', {}, 'This computer'),
      el('div.arow', {}, icon('monitor'), el('div', {}, el('b', {}, 'Let other computers use this one'), el('small', {}, h.error || (h.on ? `On. Shared folder: ${h.folder}` : 'Works while Uniroof is open. You choose for each computer what it may do here. ' + (api.win ? 'Windows asks once to allow it on your private network.' : api.mac ? 'macOS may ask once to allow it.' : '')))),
        el('label.switch', {}, el('input', { type: 'checkbox', checked: h.on, disabled: turning, 'aria-label': 'Let other computers use this one', onchange: async e => { turning = true; const on = e.target.checked; try { await call('hostSet', on); if (on && S.computers.host.on && !S.computers.host.guests.length) await call('hostCode'); } catch { /* told */ } turning = false; draw(); } }))),
      h.on ? el('div.pccode', {}, h.code && h.until > Date.now() ? el('div', {}, el('b.big', {}, h.code.replace(/(.{4})/, '$1-')), el('small', {}, `Type it on the other computer. Works once, for ten minutes.${h.addresses.length ? ` Address: ${h.addresses.join(' or ')}` : ''}`)) : null, el('button.btn', { onclick: () => call('hostCode') }, h.code ? 'New code' : 'Show a code')) : null,
      ...h.guests.flatMap(g => [el('div.arow', {}, icon('monitor'), el('div', {}, el('b', {}, g.name), el('small', {}, g.paused ? 'Stopped by you' : PC_LEVELS[Object.keys(PC_LEVELS).find(k => PC_LEVELS[k][0] === pcLevel(g.may))]?.[1] || pcParts(g.may))), g.paused ? el('button.btn', { onclick: () => call('hostResume', g.id) }, 'Allow again') : null, el('button.btn', { 'aria-haspopup': 'menu', onclick: e => pcGuestMenu(e, g) }, pcLevel(g.may), chev())), g.paused || g.may.chats !== 'full' ? null : pcApprove(g, draw)])].filter(Boolean)); body.scrollTop = at;
  };
  const d = sheet(el('dialog.card.wide', {}, el('h3', {}, 'Computers'), el('p', {}, 'Chats can work on your other computers on the same network, and you can open their chats and their screen from here. Nothing goes through the internet, and your sign-ins stay where they are.'), body, el('div.go', {}, el('button.btn.main', { type: 'button', autofocus: true, onclick: () => d.close() }, 'Done'))));
  pcDraw = draw; d.addEventListener('close', () => { pcDraw = null; }); draw(); call('computers').then(learnComputers).catch(() => {}); pcLook();
}
call('computers').then(learnComputers).catch(() => {});
