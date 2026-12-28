'use strict';
// The notice about a new version, at the bottom of the list of chats, and its few lines in Usage. What happens behind it is in src/updates.cjs.
let upd = { state: 'none' };
const chatsStill = n => n === 1 ? 'something is' : `${n} things are`;
function learnUpdate(v) { const was = upd.state; upd = v; drawUpdate(); if (popKind === 'usage' && (was !== v.state || v.state === 'getting')) { const x = $('popover').querySelector('.version'); if (x) x.replaceWith(versionPart()); } }
function drawUpdate() {
  const u = upd, x = $('update'); const news = () => el('button.news', { onclick: () => call('updatePage') }, 'What’s new'); const go = (name, text, ...a) => el('button.btn' + (text === 'Cancel' ? '' : '.main'), { onclick: () => call(name, ...a) }, text); const close = () => el('button.x', { 'aria-label': 'Close', title: 'Close', onclick: () => call('updateSeen') }, icon('x'));
  const parts = {
    available: () => ['New version available', u.error || el('span', {}, u.version + ' · ', news()), u.can ? go('updateGet', 'Update') : go('updatePage', 'Get it')],
    getting: () => [`Getting version ${u.version}`, u.unpack ? 'Unpacking…' : u.claude ? `Claude’s own part: ${u.mb} MB` : `${u.mb} of ${u.of} MB`, go('updateStop', 'Cancel')],
    ready: () => [`Version ${u.version} is ready`, u.error || 'Uniroof closes and opens again.', go('updateGo', 'Restart')],
    waiting: () => [`Restarts for ${u.version}`, u.chats ? el('span', {}, `Waits: ${chatsStill(u.chats)} still running. `, el('button.news', { onclick: askNow }, 'Restart now')) : 'In a moment…', go('updateStop', 'Cancel')],
    closing: () => ['Restarting…', u.chats ? `Waits: ${chatsStill(u.chats)} still running` : 'Checks the new files, then closes and opens again. A few minutes.', null],
    done: () => [`Updated to ${u.version}`, news(), close()],
    none: () => u.error ? ['The update did not work', u.error, close()] : null
  }[u.state]?.();
  x.hidden = !parts || !!S.far; if (x.hidden) return x.replaceChildren(); const [title, small, button] = parts; const at = x.contains(document.activeElement);
  x.replaceChildren(icon(u.state === 'done' ? 'circle-check' : 'download'), el('span', {}, el('b', {}, title), el('small' + (u.error ? '.err' : ''), {}, small)), button || ''); if (u.state === 'getting' && u.of) x.append(el('i.bar', { style: `width:${Math.min(100, Math.round(100 * u.mb / u.of))}%` })); if (at) x.querySelector('.btn')?.focus();
}
function askNow() {
  if ($('restart')) return; const d = sheet(el('dialog.card', { id: 'restart' }, el('h3', {}, 'Restart now?'), el('p', {}, `${upd.chats === 1 ? 'Something is' : `${upd.chats} things are`} still running. Restarting now stops the work. The conversations so far are saved.`),
    el('div.go', {}, el('button.btn.main', { type: 'button', autofocus: true, onclick: () => d.close() }, 'Keep waiting'), el('button.btn.bad', { type: 'button', onclick: () => { d.close(); call('updateGo', true); } }, 'Restart now'))));
}
// In Usage: which version this is, a look by hand, and the switch.
function versionPart() {
  const on = S.settings.updates !== false; const say = el('small', { role: 'status' }, { available: `Version ${upd.version} is out.`, getting: 'The new version is being fetched.', ready: `Version ${upd.version} is ready.` }[upd.state] || '');
  const look = async b => { b.disabled = true; say.textContent = 'Asking GitHub…'; try { const v = await api.call('updateLook'); say.textContent = v.state === 'none' || v.state === 'done' ? 'This is the newest version.' : `Version ${v.version} is out.`; } catch (e) { say.textContent = e.message; } b.disabled = false; };
  return el('section.version', {}, el('h3', {}, `Uniroof ${upd.now || ''}`), el('label.switch.wide', {}, el('span', {}, 'Tell me about new versions', el('small', {}, 'Asks GitHub for the latest version a few times a day. Nothing about you is sent, and nothing is installed without you.')), el('input', { type: 'checkbox', role: 'switch', checked: on, 'aria-label': 'Tell me about new versions', onchange: async e => { S.settings.updates = e.target.checked; await call('updates', e.target.checked).catch(() => {}); if (popKind === 'usage') showUsage(); } })),
    on ? el('div.look', {}, el('button.btn', { onclick: e => look(e.currentTarget) }, 'Look now'), say) : null);
}
