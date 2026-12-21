'use strict';
// Bottom left: how much of both subscriptions is used, who is working right now, and the appearance choice. Loaded after app.js.
const nowUsed = w => w.resetsAt && w.resetsAt < Date.now() ? 0 : Math.min(100, Math.round(w.used));
const top1 = p => { const l = (S.usage[p]?.windows || []).filter(w => !w.scoped); return l.length ? Math.max(...l.map(nowUsed)) : null; };
function svg(tag, attrs, ...kids) { const n = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); n.append(...kids); return n; }
const arc = (c, r, cls, pct) => svg('circle', { cx: c, cy: c, r, class: cls, 'stroke-dasharray': 2 * Math.PI * r, 'stroke-dashoffset': 2 * Math.PI * r * (1 - pct / 100), ...(pct <= 0 ? { visibility: 'hidden' } : {}) });
function drawUsage() {
  const say = p => { const s = S.status[p]; const n = top1(p); return !s ? null : s.busy ? 'signing in' : s.code === 'missing-claude' ? 'not set up' : !s.signedIn ? 'signed out' : n === null ? 'signed in' : `${n}%`; };
  const ring = (p, r) => { const n = S.status[p]?.signedIn ? top1(p) : null; return [svg('circle', { cx: 16, cy: 16, r, class: `track ${n === null ? 'off' : p}` }), ...(n ? [arc(16, r, p, n)] : [])]; };
  const line = ['claude', 'gpt'].map(p => say(p) && `${NAMES[p]} ${say(p)}`).filter(Boolean).join('  ·  ') || 'Checking…';
  $('usage').replaceChildren(svg('svg', { viewBox: '0 0 32 32', class: 'rings', 'aria-hidden': 'true' }, ...ring('claude', 13.6), ...ring('gpt', 8.6)), el('span', {}, 'Usage', el('small', {}, line)));
  $('usage').title = `Usage and settings\n${line}`; if (popKind === 'usage') showUsage();
}
function resets(t) {
  if (!t) return ''; const d = new Date(t); if (t < Date.now()) return 'Has just reset'; const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return new Date().toDateString() === d.toDateString() ? `Resets at ${time}` : `Resets ${d.toLocaleDateString([], { weekday: 'long' })} at ${time}`;
}
// --- several accounts per AI ----------------------------------------------------------------------------------------
const accs = p => S.accounts[p] || []; const many = p => accs(p).length > 1; const inUse = p => accs(p).find(a => a.active)?.id || 'main';
const accFor = (p, c) => { const pin = S.projects.get(c?.projectId)?.accounts?.[p]; return accs(p).some(a => a.id === pin) ? pin : inUse(p); };
const accName = (p, id) => { const n = accs(p).findIndex(a => a.id === id); return accs(p)[n]?.name || S.looks[p][id]?.email || `Account ${n + 1}`; };
function lookAll(p) { // the ones not in use, at most once a minute
  if (many(p)) for (const a of accs(p)) { const l = S.looks[p][a.id] ||= {}; if (a.active || Date.now() - (l.at || 0) < 60e3) continue; l.at = Date.now(); api.call('account', p, a.id).then(s => { S.looks[p][a.id] = { ...l, ...s, usage: s.usage || l.usage }; drawUsage(); }).catch(() => {}); }
}
function addAccount(p) {
  dialogBox(`Add a ${NAMES[p]} account`, `${p === 'claude' ? 'Claude’s own sign-in window opens. Choose a subscription or an API account there, and check that your browser' : `${NAMES[p]}'s sign-in page opens in your browser. Check that it`} shows the account you want to add before you approve. Your chats, skills and settings work with every account.`, null, 'Open sign-in', async () => {
    S.adding[p] = true; showUsage(); try { await api.call('addAccount', p); toast(`Added. ${NAMES[p]} now uses this account.`); } catch (e) { if (S.adding[p]) toast(e.message); } S.adding[p] = false; await refresh(p);
  });
}
function accountMenu(e, p, a) {
  const name = accName(p, a.id); const out = S.looks[p][a.id]?.signedIn === false;
  menu(e.currentTarget, [a.active ? null : { name: 'Use this account', run: () => call('useAccount', p, a.id) }, out ? { name: 'Sign in', run: async () => { signInOpens(p); try { await call('signIn', p, a.id); S.looks[p][a.id].at = 0; await refresh(p); lookAll(p); } catch { /* shown already */ } } } : null,
    { name: 'Rename', run: () => dialogBox('Rename account', 'Only used here, for example Work or Private.', name, 'Rename', v => call('nameAccount', p, a.id, v)) },
    a.id === 'main' ? null : { name: 'Remove…', bad: true, run: () => dialogBox(`Remove "${name}"?`, 'This signs the account out of Uniroof. The subscription itself and your chats stay.', null, 'Remove account', () => call('removeAccount', p, a.id)) }]);
}
function chooser(p) {
  if (!many(p)) return null; const state = a => { const l = S.looks[p][a.id]; const w = (l?.usage?.windows || []).filter(x => !x.scoped); return !l || l.signedIn === undefined ? 'Checking…' : !l.signedIn ? 'Signed out' : w.length ? w.map(x => `${x.name.replace(/ limit$/, '')} ${nowUsed(x)}%`).join(' · ') : 'Signed in'; };
  return el('div.accs', { role: 'radiogroup', 'aria-label': `${NAMES[p]} account` }, ...accs(p).map(a => el('div', {}, el('button', { role: 'radio', 'aria-checked': String(a.active), onclick: () => a.active || call('useAccount', p, a.id) }, el('span', {}, el('b', {}, accName(p, a.id)), el('small', {}, state(a))), a.active ? icon('check') : null), iconBtn('ellipsis', `Options for ${accName(p, a.id)}`, e => accountMenu(e, p, a)))));
}
const adder = p => S.adding[p] ? el('div.adding', {}, el('p', {}, p === 'claude' ? 'Waiting for the sign-in in Claude’s window.' : 'Waiting for your browser sign-in.'), el('button.btn', { onclick: () => { S.adding[p] = false; call('cancelSignIn', p); showUsage(); } }, 'Cancel')) : el('button.add', { onclick: () => addAccount(p) }, icon('plus'), 'Add account');

const got = () => `Downloading… ${S.fetching} MB so far.`;
function account(p) {
  const s = S.status[p]; const u = S.usage[p]; const head = el(`h3.${p}`, {}, el('i'), NAMES[p], s?.signedIn && u?.plan ? el('small', {}, u.plan === 'prolite' ? 'Pro Lite' : u.plan.replace(/_/g, ' ')) : null);
  if (!s) return el('section', {}, head, el('p', {}, 'Checking…')); if (s.busy) return el('section', {}, head, el('p', {}, p === 'claude' ? 'Finish signing in in Claude’s window. Close it to stop.' : 'Finish signing in in your browser.'));
  if (s.code === 'missing-claude') return el('section', {}, head, S.fetching === undefined ? el('p', {}, GET) : el('p.got', { role: 'status' }, got()), S.fetching === undefined ? el('button.btn.main', { onclick: getClaude }, 'Get Claude') : null);
  if (!s.signedIn) return el('section', {}, head, chooser(p), el('p', {}, s.code === 'missing-gpt' ? s.error : HOW(p)), s.code === 'missing-gpt' ? null : el('button.btn.main', { onclick: () => signIn(p) }, `Sign in to ${NAMES[p]}`), many(p) || S.adding[p] ? adder(p) : null);
  return el('section', {}, head, chooser(p), ...(u?.windows.length ? u.windows.map(w => { const n = nowUsed(w); return el(`div.meter.${p}`, { role: 'meter', 'aria-valuenow': n, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': `${NAMES[p]}, ${w.name}` }, el('div', {}, el('span', {}, w.name), el('span', {}, `${n}% used`)), el('span.track', {}, el('span', { style: `width:${n}%` })), el('small', {}, resets(w.resetsAt))); }) : [el('p', {}, s.api ? 'Signed in with an API account. Anthropic bills what you use; there is no weekly limit to show.' : 'Usage is shown after the first answer.')]), adder(p));
}
function showUsage() {
  const theme = S.settings.theme || 'system'; const pick = (k, n) => el('button', { role: 'radio', 'aria-checked': String(theme === k), onclick: () => { S.settings.theme = k; call('setting', 'theme', k); showUsage(); } }, n);
  const top = $('popover').scrollTop; popover('usage', $('usage'), account('claude'), account('gpt'), el('section', {}, el('h3', {}, 'Appearance'), el('div.seg', { role: 'radiogroup', 'aria-label': 'Appearance' }, pick('system', 'System'), pick('light', 'Light'), pick('dark', 'Dark')))); $('popover').scrollTop = top;
}

// --- who is working -------------------------------------------------------------------------------------------------
const working = () => [...S.chats.values()].filter(c => c.busy); const count = () => working().reduce((n, c) => n + 1 + (c.agents?.length || 0), 0);
function drawAgents() {
  const n = count(); $('agents').hidden = !n; if (n) { $('agents').replaceChildren(icon('bot'), String(n)); $('agents').title = $('agents').ariaLabel = `${n} working now`; }
  if (popKind === 'agents') { if (n) showAgents(); else closePopover(); }
}
function showAgents() {
  const doing = c => c.waiting ? 'Waiting for your answer' : c.choosing ? 'Choosing a model' : [c.run?.name || NAMES[c.provider], c.run?.effort && `${c.run.effort} thinking`, c.parent && 'helper'].filter(Boolean).join(' · ');
  popover('agents', $('agents'), el('h3', {}, `${count()} working now`), ...working().sort((a, b) => (a.parent ? 1 : 0) - (b.parent ? 1 : 0)).flatMap(c => [
    el('div.job', {}, el(`button.open.${who(c)}.busy`, { onclick: () => { closePopover(); open(c.id); } }, el('i'), el('span', {}, el('b', {}, c.title), el('small', {}, doing(c)))), el('button.btn', { onclick: () => call('stop', c.id) }, 'Stop')),
    ...(c.agents || []).map(a => el(`div.job.sub.${who(c)}`, {}, el('i'), el('span', {}, el('b', {}, a.name || 'Helper agent'), el('small', {}, `Started by ${NAMES[c.provider]}`))))]));
}

// --- one popover at a time ------------------------------------------------------------------------------------------
let popKind = null;
function popover(kind, anchor, ...kids) {
  const p = $('popover'); const a = anchor.getBoundingClientRect(); popKind = kind; p.ariaLabel = kind === 'usage' ? 'Usage and settings' : 'Working now'; p.style.setProperty('--from', 'bottom left');
  p.replaceChildren(...kids); p.hidden = false; p.style.left = '14px'; p.style.bottom = `${innerHeight - a.top + 8}px`; covering();
}
function closePopover() { if (!popKind) return; popKind = null; $('popover').hidden = true; covering(); }
addEventListener('pointerdown', e => { if (popKind && !$('popover').contains(e.target) && !$('usage').contains(e.target) && !$('menu').contains(e.target) && !e.target.closest('dialog') && !$('agents').contains(e.target)) closePopover(); });
$('usage').onclick = () => { if (popKind === 'usage') return closePopover(); showUsage(); for (const p of ['claude', 'gpt']) lookAll(p); for (const p of ['claude', 'gpt']) if (S.status[p]?.signedIn) api.call('refreshUsage', p).catch(() => {}); };
$('agents').onclick = () => popKind === 'agents' ? closePopover() : showAgents();
