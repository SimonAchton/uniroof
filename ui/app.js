'use strict';
// The window's core: shared helpers, the chat list, the conversation and the composer. projects.js, usage.js and panes.js build on it; everything starts at the bottom.
const $ = id => document.getElementById(id);
const NAMES = { claude: 'Claude', gpt: 'GPT' };
const MODES = { ask: ['Ask first', 'Reads files freely. Asks before changing anything or running commands.'], edit: ['Edit files', 'Changes files in the chat\'s folders without asking. Still asks before riskier steps.'], auto: ['Auto', 'Works on its own. A second AI check looks at each risky step and stops it or asks you.'], plan: ['Plan only', 'Looks around and proposes a plan. Changes nothing.'], full: ['Bypass permissions', 'Never asks and nothing checks it. Can change anything on this computer.'] };
const REVIEW = 'Review the uncommitted changes in this folder. Look for bugs, risks and leftovers, most serious first. Do not change any files.';
const S = { chats: new Map(), projects: new Map(), groups: [], cur: null, proj: null, targets: new Map(), finding: 0, items: [], shown: 150, settings: {}, home: '', tab: 'chats', earlier: null, preview: null, models: {}, status: {}, usage: {}, accounts: {}, looks: { claude: {}, gpt: {} }, adding: {}, drafts: new Map(), commands: new Map() };

// el('div.card', { onclick }, child, 'text') -> element. Text is always inserted as text, never as HTML.
const some = kids => kids.flat().filter(k => k !== null && k !== undefined && k !== false && k !== '');
function el(spec, props, ...kids) {
  const [tag, ...cls] = spec.split('.'); const n = document.createElement(tag || 'div'); if (cls.length) n.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) { if (v === undefined || v === null || v === false) continue; if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (k in n && k !== 'list') n[k] = v; else n.setAttribute(k, v); }
  n.append(...some(kids)); return n;
}
// A window onto another computer's chats (S.far) is this same page; what that computer does not allow is not offered.
const RANKS = { files: ['off', 'read', 'write'], chats: ['off', 'read', 'use', 'full'] };
const can = (what, need) => !S.far || RANKS[what].indexOf(S.far.may[what]) >= RANKS[what].indexOf(need);
const call = (...a) => api.call(...a).catch(e => { toast(e.message); throw e; });
let toastTimer; function toast(t) { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 5000); }
const chat = () => S.chats.get(S.cur); const who = c => { const p = c?.provider || c?.ai; return p ? markOf(p) : 'any'; }; // style of a chat; 'any' until an AI is chosen
// The dot before a chat shows its state, not its AI: working (pulsing), needs you, finished and not yet read.
const STATES = { need: 'Needs your input', work: 'Working', done: 'Finished, not read yet' };
const stateOf = c => c.waiting ? 'need' : c.busy ? 'work' : c.unread && c.id !== S.cur ? 'done' : '';
const dot = c => { const s = stateOf(c); return el(`i.dot${s ? '.' + s : ''}`, s ? { role: 'img', 'aria-label': STATES[s] } : { 'aria-hidden': 'true' }); };
const iconBtn = (name, title, onclick, extra) => el('button.ico', { title, 'aria-label': title, onclick, ...extra }, icon(name));
const chev = () => { const i = icon('chevron-right'); i.classList.add('chev'); return i; };
// Shortcuts use Cmd on a Mac and Ctrl elsewhere. They are written as "Ctrl+N" in the code and shown the way the system writes them.
const held = e => api.mac ? e.metaKey && !e.ctrlKey : e.ctrlKey; const combo = s => api.mac ? s.replace('Ctrl+Shift+', '⇧⌘').replace('Ctrl+', '⌘') : s; const BIN = api.win ? 'Recycle Bin' : 'Trash';
const fileUrl = p => S.far ? `uniroof-far://${S.far.key}/?p=${encodeURIComponent(p)}` : 'file:///' + encodeURI((api.win ? p.replace(/\\/g, '/') : p).replace(/^\//, '')).replace(/#/g, '%23').replace(/\?/g, '%3F');

const filmUrl = (p, id) => S.far ? `${fileUrl(p)}&c=${encodeURIComponent(id)}` : `uniroof-film://film/?o=${encodeURIComponent(id)}&p=${encodeURIComponent(p)}`; // open.cjs looks whether that chat may show it

// --- markdown ---------------------------------------------------------------------------------------------------
// A picture in an answer is shown when it lies on this computer. One from the internet stays a link, so that nothing is fetched by itself.
const attr = s => String(s || '').replace(/[&"<>]/g, x => `&#${x.charCodeAt(0)};`); const PICTURE = /\.(png|jpe?g|gif|webp)$/i, FILM = /\.(mp4|webm)$/i;
// [name](file or folder) in an answer; what follows a file as its line is left out. A web address is none, and a network one becomes words.
const local = h => { h = h.replace(/(#L\d[^/]*|(:\d+){1,2})$/i, ''); return /^(file:|[a-z]:[\\/]|(?!#|[a-z][a-z+.-]*:).)/i.test(h) ? h : null; };
marked.use({ gfm: true, breaks: true, renderer: { link({ href, tokens }) { const p = local(href); return p ? `<a data-file="${attr(p)}">${this.parser.parseInline(tokens)}</a>` : false; }, image({ href, text }) { return /^(data|blob):/i.test(href) ? `<img src="${attr(href)}" alt="${attr(text)}">` : /^https?:/i.test(href) ? `<a href="${attr(href)}">${attr(text || 'Picture')}</a>` : `<span data-pic="${attr(href)}">${attr(text)}</span>`; } } });
// A path as a chat writes it -> a file on this computer, or null. Never a network address.
function picPath(p, cwd, kind = PICTURE) {
  if (/^file:\/\/(?!\/|[a-z]:)/i.test(p)) return null; if (/^file:/i.test(p)) { p = p.replace(/^file:(\/\/)?/i, ''); if (/^\/[a-z]:/i.test(p)) p = p.slice(1); } try { p = decodeURIComponent(p); } catch { /* as it is */ }
  const whole = x => (/^[a-z]:[\\/]/i.test(x) || /^\/(?![\\/])/.test(x)) && kind.test(x); if (whole(p)) return p; if (/^[\\/]|^[a-z]+:/i.test(p) || !cwd) return null; p = `${cwd.replace(/[\\/]$/, '')}/${p.replace(/^\.[\\/]/, '')}`; return whole(p) ? p : null;
}
function pic(path, name, cwd) {
  const p = path && picPath(path, cwd); const chip = () => el('span.chip', { title: path || '' }, icon('image'), name || path || 'Picture'); if (!p) return chip();
  const img = el('img.pic', { alt: name || 'Picture', loading: 'lazy', tabIndex: 0, role: 'button', title: 'Show larger', onclick: () => large(img), onkeydown: e => { if (e.key === 'Enter') large(img); } });
  img.addEventListener('error', () => img.replaceWith(chip())); img.addEventListener('load', () => grown(img)); img.src = fileUrl(p); return img;
}
const grown = n => { const s = $('scroll'); if (s.contains(n) && s.scrollHeight - s.scrollTop - s.clientHeight < n.offsetHeight + 90) toEnd(); }; // what came in late pushes the end down
// A film (mp4, webm) with its player. It loads when it comes near the view, and then only as much as its first picture needs.
const near = new IntersectionObserver(l => { for (const x of l) if (x.isIntersecting) { near.unobserve(x.target); x.target.src = x.target.dataset.src; } }, { rootMargin: '500px' });
function film(path, name, at) {
  const p = !S.preview && at?.id && picPath(path, at.cwd, FILM); name ||= path.split(/[\\/]/).pop(); const other = () => S.far || !p ? el('span.chip', { title: path }, icon('file'), name) : fileLink(p, [name], at); if (!p) return other();
  const v = el('video', { controls: true, preload: 'metadata', 'aria-label': name, 'data-src': filmUrl(p, at.id) }); const box = el('span.film', {}, v, el('small', {}, el('span', { title: p }, name), S.far ? null : el('button', { onclick: () => call('openLink', at.id, p, true).catch(() => {}) }, 'Show in folder')));
  v.addEventListener('error', () => { if (!v.readyState) box.replaceWith(other()); }); v.addEventListener('loadedmetadata', () => grown(box)); near.observe(v); return box;
}
// Opens on this computer, and only what lies in the folder of the chat; main.cjs looks at that.
function fileLink(path, kids, at) {
  const p = !S.far && !S.preview && at && picPath(path, at.cwd, /./); if (!p) return el('span', { title: path }, ...kids); const go = e => { e.preventDefault(); call('openLink', at.id, p).catch(() => {}); };
  return el('a.filelink', { role: 'link', tabIndex: 0, title: `Open ${p}`, onclick: go, onkeydown: e => { if (e.key === 'Enter') go(e); } }, ...kids);
}
function large(img) { const d = sheet(el('dialog.large', { onclick: () => d.close(), 'aria-label': img.alt }, el('img', { src: img.src, alt: img.alt }), iconBtn('x', 'Close', () => d.close()))); }
// Text of a chat never makes this computer open a file or a network folder: only links the user clicks, and pictures that carry their own data.
DOMPurify.addHook('afterSanitizeAttributes', n => { if (n.nodeName.toLowerCase() === 'a') return; for (const k of ['src', 'srcset', 'href', 'xlink:href', 'poster', 'background']) if (n.hasAttribute?.(k) && !/^(data|blob):/i.test(n.getAttribute(k).trim())) n.removeAttribute(k); });
function markdown(text, at = S.preview || chat() || project(), live) { // at: the chat or project it belongs to; live: still being written, so drawn again and again
  const box = el('div.msg'); box.innerHTML = DOMPurify.sanitize(marked.parse(text), { FORBID_TAGS: ['style', 'form', 'input', 'button', 'iframe'], FORBID_ATTR: ['style'], ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel|chat):|[^a-z]|[a-z+.-]+(?:[^a-z+.:-]|$))/i });
  for (const a of box.querySelectorAll('a[href^="chat:" i]')) a.replaceWith(chatLink(a));
  for (const x of box.querySelectorAll('[data-pic]')) x.replaceWith(FILM.test(x.dataset.pic) ? (live ? el('span.chip', {}, icon('file'), x.textContent || x.dataset.pic) : film(x.dataset.pic, x.textContent, at)) : pic(x.dataset.pic, x.textContent, at?.cwd));
  for (const a of box.querySelectorAll('a[data-file]')) a.replaceWith(fileLink(a.dataset.file, [...a.childNodes], at));
  for (const pre of box.querySelectorAll('pre')) {
    const code = pre.querySelector('code') || pre; const lang = (code.className.match(/language-([\w+#-]+)/) || [])[1] || '';
    if (lang && hljs.getLanguage(lang) && code.textContent.length < 50000) code.innerHTML = hljs.highlight(code.textContent, { language: lang }).value;
    const wrap = el('div.code'); pre.replaceWith(wrap); wrap.append(el('div', {}, el('span', {}, lang || 'text'), el('button', { onclick: e => copy(code.textContent, e.target) }, 'Copy')), pre);
  }
  return box;
}
// [Title](chat:id) in an answer opens that chat. The dot shows how it is doing right now.
function chatLink(a) {
  let to = a.getAttribute('href').slice(5).replace(/^\/+/, ''); try { to = decodeURIComponent(to); } catch { /* as it is */ } const c = S.chats.get(to) || [...S.chats.values()].find(x => x.title === to); const far = !c && teamChat(to); if (far) return el('a.chatlink', { role: 'link', tabIndex: 0, 'data-chat': far.id, title: teamTitle(far), onclick: e => { e.preventDefault(); teamOpen(far); }, onkeydown: e => { if (e.key === 'Enter') teamOpen(far); } }, dot(far), a.textContent); if (!c) return el('span', {}, a.textContent);
  const go = e => { e.preventDefault(); openAt(c.id); }; return el('a.chatlink', { role: 'link', tabIndex: 0, 'data-chat': c.id, title: linkTitle(c), onclick: go, onkeydown: e => { if (e.key === 'Enter') go(e); } }, dot(c), a.textContent);
}
const linkTitle = c => [`Open ${c.title}`, STATES[stateOf(c)]].filter(Boolean).join(' · ');
function drawLinks(c) { for (const a of document.querySelectorAll('.chatlink')) if (a.dataset.chat === c.id) { a.title = linkTitle(c); a.querySelector('.dot').replaceWith(dot(c)); } }
// Opens a chat at the question or approval that waits there, otherwise at its end.
async function openAt(id) {
  if (!S.chats.has(id)) return toast('That chat no longer exists.'); await open(id); const i = S.cur === id && S.items.find(x => x.kind === 'ask' && x.state !== 'done' && x.state !== 'expired'); const n = i && nodes.get(i.id); if (!n) return;
  n.scrollIntoView({ block: 'center' }); if (!calm.matches) n.animate([{ scale: 1 }, { scale: 1.015 }, { scale: 1 }], { duration: 420, delay: 200, easing: GLIDE });
}
// Above the message field of a project manager, or of a chat with helpers: the chats of theirs that wait for the user.
function drawWaits() {
  const at = $('dock').querySelector('.waits'); if (!at) return; const c = chat(); const l = c ? [...S.chats.values()].filter(x => x.waiting && x.id !== c.id && (x.parent === c.id || c.role === 'manager' && c.projectId && x.projectId === c.projectId)) : [];
  const far = c?.role === 'manager' && c.projectId ? teamChats(c.projectId).filter(x => x.waiting) : []; at.hidden = !l.length && !far.length; at.replaceChildren(...l.map(x => el('button.btn', { onclick: () => openAt(x.id), title: linkTitle(x) }, dot(x), el('span', {}, x.title), el('span.soft', {}, 'needs you'), icon('chevron-right'))), ...far.map(x => el('button.btn', { onclick: () => teamOpen(x), title: teamTitle(x) }, dot(x), el('span', {}, x.title), el('span.soft', {}, `needs you, on ${x.on}`), icon('chevron-right'))));
}
async function copy(text, btn) { await navigator.clipboard.writeText(text); const old = [...btn.childNodes]; btn.replaceChildren(btn.querySelector('.icon') ? icon('check') : 'Copied'); setTimeout(() => btn.replaceChildren(...old), 1400); }

// --- sidebar ----------------------------------------------------------------------------------------------------
function when(t) {
  const d = new Date(); d.setHours(0, 0, 0, 0); const day = 864e5;
  return t >= d ? 'Today' : t >= d - day ? 'Yesterday' : t >= d - 7 * day ? 'Last 7 days' : t >= d - 30 * day ? 'Last 30 days' : 'Older';
}
function drawList() {
  const q = $('search').value.trim().toLowerCase(); find(q); const hit = S.found?.q === q && S.found.where === S.tab ? S.found : null; const snip = new Map((hit?.chats || []).map(x => [x.id, x.snippet])); const box = $('list'); const top = box.scrollTop; const out = []; let head = '';
  const section = t => { if (t !== head) { head = t; out.push(el('h2', S.tab === 'chats' && !['Projects', 'Groups'].includes(t) ? dropOn({ projectId: null, groupId: null, ...(t === 'Pinned' ? { pinned: true } : {}) }) : {}, t)); } };
  $('tabChats').ariaSelected = String(S.tab === 'chats'); $('tabEarlier').ariaSelected = String(S.tab === 'earlier');
  const more = (name, run) => el('button.more', { 'aria-label': `Options for ${name}`, onclick: run }, icon('ellipsis'));
  const row = (c, child) => el(`div.row.${who(c)}${child ? '.child' : ''}${c.id === S.cur ? '.on' : ''}${c.unread && c.id !== S.cur ? '.unread' : ''}`, { 'data-k': c.id, 'data-s': stateOf(c), oncontextmenu: e => chatMenu(e, c), ...dragRow(c, child) },
    el('button.open', { onclick: () => open(c.id), title: [c.title, STATES[stateOf(c)], NAMES[c.provider]].filter(Boolean).join(' · ') }, dot(c), el('span.name', {}, c.title), c.pinned && child ? icon('pin') : null, c.archived ? el('span.tag', {}, 'Archived') : c.parent ? el('span.tag', {}, 'Helper') : null, snip.has(c.id) && !c.title.toLowerCase().includes(q) ? el('span.snip', {}, snip.get(c.id)) : null),
    more(c.title, e => chatMenu(e, c)));
  const shown = c => (!c.parent || c.busy || c.waiting || c.id === S.cur) && (q ? c.title.toLowerCase().includes(q) || snip.has(c.id) : !c.archived);
  if (S.tab === 'chats') {
    for (const p of [...S.projects.values()].sort((a, b) => (b.pinned || 0) - (a.pinned || 0) || a.name.localeCompare(b.name))) {
      const kids = everyone(p.id).filter(shown).sort((a, b) => (b.role === 'manager') - (a.role === 'manager') || (b.pinned || 0) - (a.pinned || 0) || b.updatedAt - a.updatedAt); const far = teamChats(p.id).filter(c => !q || c.title.toLowerCase().includes(q)); if (q && !kids.length && !far.length && !p.name.toLowerCase().includes(q)) continue;
      const shut = p.collapsed && !q; const need = everyone(p.id).some(c => c.waiting) || far.some(c => c.waiting); section('Projects');
      out.push(el(`div.row.proj${p.id === S.proj ? '.on' : ''}${kids.some(c => c.unread) ? '.unread' : ''}`, { 'data-k': 'p' + p.id, oncontextmenu: e => projectMenu(e, p), ...dropOn({ projectId: p.id }) },
        el('button.fold', { 'aria-expanded': String(!shut), 'aria-label': `Chats in ${p.name}`, onclick: () => call('updateProject', p.id, { collapsed: !p.collapsed }) }, icon('chevron-right')),
        el('button.open', { onclick: () => openProject(p.id) }, el('span.name', {}, p.name), p.pinned ? icon('pin') : null, need && shut ? el('span.tag.need', {}, 'Needs you') : shut && kids.length ? el('span.tag', {}, String(kids.length)) : null),
        more(p.name, e => projectMenu(e, p))), ...(shut ? [] : [...kids.map(c => row(c, true)), ...far.map(teamRow)]));
    }
    out.push(...groupRows({ q, row, shown, section, more }));
    const all = [...S.chats.values()].filter(c => !S.projects.has(c.projectId) && !inGroup(c) && shown(c)).sort((a, b) => (b.pinned || 0) - (a.pinned || 0) || b.updatedAt - a.updatedAt);
    for (const c of all) { section(c.pinned ? 'Pinned' : when(c.updatedAt)); out.push(row(c)); }
    if (!out.length) out.push(el('p.empty', {}, !q ? 'Your chats will be listed here.' : q.length < 3 || hit ? 'No chat has that in it.' : 'Searching inside chats…'));
  } else if (!S.earlier) out.push(el('p.empty', {}, 'Looking for your Claude Code and Codex chats…'));
  else {
    const inside = new Map((hit?.earlier || []).map(h => [h.id, h])); const rows = S.earlier.rows.filter(h => !q || h.title.toLowerCase().includes(q) || (h.cwd || '').toLowerCase().includes(q) || inside.has(h.id));
    const known = new Set(rows.map(h => h.id)); rows.push(...[...inside.values()].filter(h => !known.has(h.id))); rows.sort((a, b) => b.updatedAt - a.updatedAt); for (const e of S.earlier.errors) out.push(el('p.empty', {}, e));
    if (hit?.building) out.push(el('p.empty', {}, `Still reading earlier chats for search (${hit.done} of ${hit.total}), so some may be missing.`));
    for (const h of rows) { const s = inside.get(h.id)?.snippet; section(when(h.updatedAt)); out.push(el(`div.row${S.preview?.id === h.id ? '.on' : ''}`, {}, el(`button.open.${h.provider}`, { onclick: () => preview(h), title: `${NAMES[h.provider]} · ${h.title}\n${h.cwd || ''}` }, el('i'), el('span.name', {}, h.title), s && s !== h.title && !h.title.toLowerCase().includes(q) ? el('span.snip', {}, s) : null))); }
    if (!rows.length) out.push(el('p.empty', {}, q.length >= 3 && !hit ? 'Searching inside chats…' : 'Nothing found.'));
  }
  glide(box, S.tab + '|' + q, () => { box.replaceChildren(...out); box.scrollTop = top; });
}
// Words typed in the search box are also looked for inside the chats, after a short pause.
let finding, findingKey;
function find(q) {
  const where = S.tab; const k = where + '|' + q; if (q.length < 3 || (S.found?.q === q && S.found.where === where) || findingKey === k) return; clearTimeout(finding); findingKey = k;
  finding = setTimeout(async () => { const r = await api.call('search', q, where).catch(() => null); if (findingKey === k) findingKey = null; if (r && $('search').value.trim().toLowerCase() === q && S.tab === where) { S.found = { q, where, ...r }; drawList(); if (r.building) setTimeout(() => { if (S.found?.q === q) { S.found = null; drawList(); } }, 4000); } }, 280);
}
async function refresh(p) {
  S.accounts[p] = await api.call('accounts', p).catch(() => []); const on = inUse(p); S.status[p] = await api.call('status', p).catch(e => ({ signedIn: false, error: e.message })); S.looks[p][on] = { ...S.looks[p][on], ...S.status[p] }; S.usage[p] = S.looks[p][on].usage || S.accounts[p].find(a => a.active)?.usage; drawUsage(); if (S.status[p].signedIn) api.call('refreshUsage', p).catch(() => {}); api.call('models', p).then(m => { S.models[p] = m; if (chat()) drawBar(); }).catch(() => {});
}
// GPT signs in on a web page. Claude signs in inside its own program, where a subscription and an API account are both on offer.
const ownWindow = p => p === 'claude' && api.win; // elsewhere Claude's program signs in through the browser too
const signInOpens = p => toast(ownWindow(p) ? 'Claude’s own sign-in window is opening.' : `${NAMES[p]}’s sign-in page opens in your browser.`);
const HOW = p => ownWindow(p) ? 'Claude’s own sign-in window opens. Choose your subscription or an API account there.' : p === 'claude' ? 'Sign in with your subscription or an API account. It opens in your browser.' : 'Sign in with your own account. It opens in your browser.';
const GET = 'Claude runs in Anthropic’s own program. Uniroof downloads it from Anthropic’s npm page and checks that it is the published file.';
async function getClaude() {
  if (S.fetching !== undefined) return; S.fetching = 0; drawUsage(); if (popKind === 'usage') showUsage();
  try { await api.call('getClaude'); S.fetching = undefined; await refresh('claude'); toast(S.status.claude?.signedIn ? 'Claude is ready.' : 'Claude is ready. Sign in to use it.'); } catch (e) { S.fetching = undefined; toast(e.message); } if (popKind === 'usage') showUsage(); if (chat()) drawLog();
}
async function signIn(p) {
  S.status[p] = { busy: true }; drawUsage(); signInOpens(p);
  try { await api.call('signIn', p); toast(`Signed in to ${NAMES[p]}.`); } catch (e) { toast(e.message); } await refresh(p);
}

// --- menus and dialogs ------------------------------------------------------------------------------------------
let menuFrom = null, menuAt = null, menuSkip = null, menuSel = 0;
const menuItems = () => [...$('menu').querySelectorAll('button')];
function choose(n) { const b = menuItems(); if (!b.length) return; menuSel = (n + b.length) % b.length; b.forEach((x, i) => x.classList.toggle('sel', i === menuSel)); b[menuSel].scrollIntoView({ block: 'nearest' }); }
function menu(anchor, entries) {
  if (menuSkip === anchor) { menuSkip = null; return; } // a second click on the same button closes the menu
  const typing = anchor.tagName === 'TEXTAREA'; const a = typing ? box.getBoundingClientRect() : anchor.isConnected ? anchor.getBoundingClientRect() : menuAt; menuAt = a; menuFrom = anchor; const m = $('menu');
  m.replaceChildren(...entries.filter(Boolean).map(e => e.node ? e.node : e.head ? el('h2', {}, e.head) : el(`button${e.bad ? '.bad' : ''}`, { role: 'menuitem', 'aria-checked': e.on ? 'true' : null, onclick: () => { closeMenu(); e.run(); } }, el('span', {}, e.name), e.on ? icon('check') : null, e.note ? el('small', {}, e.note) : null)));
  const card = anchor.closest('dialog[open]'); if (card) { card.append(m); m.popover = 'manual'; m.showPopover(); } // only what is inside an open card can be used, and only the top layer is not cut off by it
  m.hidden = false; const h = m.offsetHeight; const w = m.offsetWidth; const up = typing || a.bottom + h + 8 > innerHeight;
  m.style.setProperty('--from', up ? 'bottom left' : 'top left'); m.style.left = Math.max(8, Math.min(a.left, innerWidth - w - 8)) + 'px'; m.style.top = up ? 'auto' : a.bottom + 4 + 'px'; m.style.bottom = up ? Math.max(8, Math.min(innerHeight - a.top + 6, innerHeight - h - 8)) + 'px' : 'auto';
  if (typing) choose(0); else (m.querySelector('[aria-checked=true]') || m.querySelector('button'))?.focus(); covering();
}
function hideMenu() { const m = $('menu'); if (m.hidden) return; if (m.popover) { m.popover = null; $('popover').before(m); } m.hidden = true; covering(); }
function closeMenu() { if ($('menu').hidden) return; hideMenu(); if (menuFrom?.isConnected) menuFrom.focus(); }
function chatMenu(e, c) {
  e.preventDefault(); const at = e.currentTarget; if (!can('chats', 'use')) return; const all = can('chats', 'full');
  menu(at, [
    { name: 'Rename', run: () => rename(c) }, { name: c.pinned ? 'Unpin' : 'Pin to top', run: () => call('update', c.id, { pinned: !c.pinned }) },
    !c.parent && c.role !== 'manager' ? { name: 'Move to…', note: placeOf(c), run: () => moveMenu(at, c) } : null, all && c.projectId && !c.parent ? c.role === 'manager' ? { name: 'Stop being project manager', run: () => call('setManager', c.projectId, false) } : { name: 'Make project manager', note: 'Splits up your requests and hands them out', run: () => makeManager(c) } : null,
    ...(S.far || c.parent ? [] : ['claude', 'gpt'].filter(p => many(p) && (!c.ai || c.ai === p)).map(p => ({ name: `${NAMES[p]} account`, note: accPin(p, c) ? accName(p, accPin(p, c)) : `Same as ${projPin(p, c) ? 'the project' : 'everywhere'}`, run: () => chatAccount(at, p, c) }))), all ? { name: 'Folders…', note: folderNote(c), run: () => folderMenu(at, c) } : null, all && !S.far && c.projectId ? { name: 'Kind of work…', note: c.kind ? 'Fixed, for the usage of the project' : 'Judged by what it does, for the usage of the project', run: () => kindMenu(at, c) } : null, all && !c.session && !c.busy && !c.copyOf && !(c.id === S.cur && S.items.length) ? { name: 'Work in a separate copy', note: 'Own git branch and folder, so chats do not write over each other', run: () => call('separate', c.id) } : null, all && c.copyOf ? { name: 'Remove separate copy…', run: () => dropCopy(c) } : null, !all || !c.copyOf && (c.session || c.busy) ? null : { name: 'Separate copy commands…', note: 'Run when a copy is made or removed', run: () => copyCommands(c.copyOf || c.cwd) }, { name: c.archived ? 'Move back to chats' : 'Archive', run: () => call('update', c.id, { archived: !c.archived }) },
    !all ? null : { name: 'Delete…', bad: true, run: () => dialogBox(`Delete "${c.title}"?`, c.linked ? 'This removes it from Uniroof only. The original in the other app stays.' : 'This removes the chat from Uniroof for good.' + (c.copyOf ? ` Its separate copy of the folder and the branch ${c.branch} stay.` : ''), null, 'Delete', () => call('remove', c.id)) },
  ]);
}
function sheet(d) { d.addEventListener('close', () => { if (d.contains($('menu'))) hideMenu(); covering(); setTimeout(() => d.remove(), 260); }); document.body.append(d); d.showModal(); covering(); return d; }
// Closing the window while chats work: they are named, and staying open is the default.
function askQuit(l) {
  if ($('quit')) return; const n = l.length; const names = l.slice(0, 4).map(c => el('li', {}, el('i.dot.work'), el('span', {}, c.title), c.helper ? el('span.tag', {}, 'Helper') : null)); if (n > 4) names.push(el('li', {}, el('span', {}, `and ${n - 4} more`)));
  const d = sheet(el('dialog.card', { id: 'quit' }, el('h3', {}, n === 1 ? 'A chat is still working' : `${n} chats are still working`), el('p', {}, 'Quitting stops the work. The conversation so far is saved.'), el('ul.still', {}, ...names),
    el('div.go', {}, el('button.btn.main', { type: 'button', autofocus: true, onclick: () => d.close() }, 'Keep open'), el('button.btn.bad', { type: 'button', onclick: () => call('quit') }, 'Quit'))));
}
// Uniroof stopped unexpectedly several times within an hour: it wakes nobody by itself then, here or on a paired computer.
function askCrash({ held, remote }) {
  $('crash')?.remove(); if (!held && !remote.length) return; const still = l => el('ul.still', {}, ...[...l.slice(0, 6), ...(l.length > 6 ? [`and ${l.length - 6} more`] : [])].map(t => el('li', {}, el('span', {}, t)))); const go = yes => () => { d.close(); call('crashGo', yes); };
  const d = sheet(el('dialog.card', { id: 'crash' }, el('h3', {}, 'The work was not continued'), ...(held ? [el('p', {}, `Uniroof stopped unexpectedly ${held.times} times within an hour. So that this does not go round in circles, nobody was told to go on. These chats were working:`), still(held.chats)] : []),
    ...remote.flatMap(r => [el('p', {}, `On ${r.name} it happened several times within an hour. These chats were working there, and can be woken in the window there:`), still(r.chats)]),
    el('div.go', {}, held ? el('button.btn.main', { type: 'button', autofocus: true, onclick: go(false) }, 'Leave them') : null, el('button.btn' + (held ? '' : '.main'), { type: 'button', onclick: go(!!held) }, held ? 'Wake them now' : 'OK'))));
}
// The connection to the other computer ended. What was typed is kept for when it is back; the page then loads anew.
function askLost(e) {
  sessionStorage.setItem('drafts', JSON.stringify([...S.drafts].map(([k, d]) => [k, { ...d, quotes: (d.quotes || []).map(({ range, ...q }) => q) }]))); $('lost')?.remove(); const bad = el('p.error', { hidden: true, role: 'alert' });
  const again = el('button.btn.main', { type: 'button', autofocus: true, onclick: async () => { again.disabled = true; bad.hidden = true; await api.call('again').catch(x => { bad.textContent = x.message; bad.hidden = false; }); again.disabled = false; } }, 'Try again');
  const d = sheet(el('dialog.card', { id: 'lost' }, el('h3', {}, e.refused ? `${S.far.name} does not allow this now` : `The connection to ${S.far.name} was lost`), el('p', {}, e.text), bad, el('div.go', {}, again, el('button.btn', { type: 'button', onclick: () => call('window', 'close') }, 'Close window')))); d.addEventListener('cancel', x => x.preventDefault());
}
function dialogBox(title, text, value, action, done) {
  const input = value === null ? null : el('input', { type: 'text', value, 'aria-label': title });
  const d = sheet(el('dialog.card', {}, el('h3', {}, title), text ? el('p', {}, text) : null, el('form', { method: 'dialog', onsubmit: () => done(input?.value.trim()) }, input, el('div.go', {}, el('button.btn.main', { type: 'submit' }, action), el('button.btn', { type: 'button', onclick: () => d.close() }, 'Cancel')))));
  input?.select(); return d;
}
// Removing a copy says what would be lost; when something would be, it asks a second time.
async function dropCopy(c) {
  const s = await call('copyState', c.id); const n = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`; const lost = [s.dirty && n(s.dirty, 'uncommitted file'), s.ahead && `${n(s.ahead, 'commit')} not on any other branch`].filter(Boolean).join(' and ');
  const go = () => call('removeCopy', c.id, { dirty: s.dirty, ahead: s.ahead, tip: s.tip }).then(() => { if (P.side) setSide(P.side); });
  dialogBox('Remove the separate copy?', `${lost ? `The copy still has ${lost}.` : 'Everything in it is committed and also on another branch.'} The copy's folder, with any files git ignores, and the branch ${c.branch} are deleted. This chat goes on in ${c.copyOf}.`, null, lost ? 'Continue' : 'Remove copy',
    () => lost ? setTimeout(() => dialogBox('Delete work that exists nowhere else?', `${lost[0].toUpperCase() + lost.slice(1)} will be deleted for good. This cannot be undone.`, null, 'Delete it', go).querySelector('button[type=button]').focus(), 280) : go());
}
async function copyCommands(cwd) {
  const s = await call('copyCommands', cwd); const field = (k, name, hint) => el('label.field', {}, name, el('input', { type: 'text', value: s[k], placeholder: hint, spellcheck: false, 'data-k': k }));
  const setup = field('setup', 'After making a copy', 'npm install'), cleanup = field('cleanup', 'Before removing a copy', 'Nothing'); const v = l => l.querySelector('input').value.trim();
  const d = sheet(el('dialog.card', {}, el('h3', {}, 'Separate copy commands'), el('p', {}, `For ${s.root}. They run in the copy, ${api.win ? 'in Windows’ command prompt' : 'in this computer’s shell'}. Only you can set them here; a project can never bring its own.`),
    el('form', { method: 'dialog', onsubmit: () => call('setCopyCommands', s.root, { setup: v(setup), cleanup: v(cleanup) }) }, setup, cleanup, el('div.go', {}, el('button.btn.main', { type: 'submit' }, 'Save'), el('button.btn', { type: 'button', onclick: () => d.close() }, 'Cancel')))));
}
const rename = c => dialogBox('Rename chat', '', c.title, 'Rename', v => v && call('update', c.id, { title: v }));

// --- transcript -------------------------------------------------------------------------------------------------
const nodes = new Map(); // item id -> element
const isStep = i => i.kind === 'tool' || i.kind === 'thinking';
const lastFinal = () => S.items.filter(i => i.final).at(-1);
const plainLine = t => t.replace(/```[\s\S]*?(```|$)/g, ' ').replace(/[*_`#>|]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 160);
function draw(item) {
  const c = S.preview || S.chats.get(item.chatId) || chat(); const inProject = !!S.proj;
  if (item.kind === 'user') return el(`div.msg.user${item.queued ? '.queued' : ''}`, {}, item.files?.length ? el('div.files', {}, item.files.map(f => !f.path || PICTURE.test(f.path) ? pic(f.path, f.name) : el('span.chip', {}, f.name))) : null, userText(item.text), item.queued ? el('small', {}, 'Waiting for the current answer to finish') : item.cancelled ? el('small', {}, 'Not sent') : inProject && c ? el('small', {}, `To ${c.title}`) : null);
  if (item.kind === 'assistant') {
    const m = markdown(item.text || '', c, item.live); m.said = item.text; const r = item.run; const mine = !inProject && !S.preview && chat(); const last = mine && !mine.busy && item.id === lastFinal()?.id;
    return el('div.reply', {}, inProject ? speaker(item) : null, m, item.live ? null : el(`div.acts${item.final ? '' : '.float'}`, {}, iconBtn('copy', 'Copy', e => copy(item.text, e.currentTarget)),
      can('chats', 'use') && (S.preview || (item.final && mine)) ? iconBtn('split', 'Branch: continue from here in a new chat', async () => { const h = S.preview; const n = h ? await call('branchEarlier', h, S.items.indexOf(item), item.text) : await call('branch', S.cur, item.id); S.chats.set(n.id, n); if (h) { S.tab = 'chats'; S.earlier = null; } open(n.id); }) : null,
      last && r?.why && can('chats', 'use') ? el('button', { title: 'Asks the same thing again with a stronger model or more thinking', onclick: () => call('again', S.cur) }, icon('circle-arrow-up'), 'Try a stronger model') : null, r && item.final ? el('span', {}, [r.name || NAMES[r.provider], r.effort && `${r.effort} thinking`, r.why].filter(Boolean).join(' · ')) : null));
  }
  if (item.kind === 'peer' || item.kind === 'sent') { // one line until opened
    const id = item.fromId || item.toId; const there = teamChat(id); const known = S.chats.get(id) || there; const p = known?.provider || item.fromProvider || item.toProvider || 'any'; const title = S.chats.get(id)?.title || item.fromTitle || item.toTitle || 'a deleted chat'; const sent = item.kind === 'sent';
    const label = sent ? (item.helper ? 'Started helper' : 'To') : item.helper ? 'Helper finished' : item.reply ? 'Answer from' : 'From';
    return el(`details.peer.${p}`, {}, el('summary', {}, icon(item.helper ? 'users' : 'arrow-left-right'), sent && inProject ? el('b', {}, c?.title || '') : null, sent && inProject ? label.toLowerCase() : label, el('i'), el('b', {}, title), el('span', {}, plainLine(item.text)), chev()),
      el('div', {}, markdown(item.text), item.files?.length ? el('div.shots', {}, item.files.map(f => el('figure', {}, el('img', { src: fileUrl(f.path), alt: f.name }), el('figcaption', {}, f.name)))) : null, S.chats.has(id) ? el('button.btn', { onclick: () => open(id) }, 'Open this chat') : there ? el('button.btn', { onclick: () => teamOpen(there) }, `Open it on ${there.on}`) : null));
  }
  if (item.kind === 'todo') return todoView(item, 'Plan');
  if (item.kind === 'error') return el('div.card', {}, inProject ? speaker(item) : null, el('p.error', {}, item.text), S.far ? null : item.code?.startsWith('signin-') ? el('div.go', {}, el('button.btn.main', { onclick: () => signIn(item.code.slice(7)) }, `Sign in to ${NAMES[item.code.slice(7)]}`), inProject ? null : el('button.btn', { onclick: retry }, 'Send again')) : item.code === 'missing-claude' ? el('div.go', {}, el('button.btn.main', { onclick: () => { getClaude(); showUsage(); } }, 'Get Claude')) : null);
  if (item.kind === 'blocked') return drawBlocked(item);
  if (item.kind === 'note') return el('p.note', {}, item.text);
  if (item.kind === 'ask') return item.ask === 'question' ? drawQuestion(item) : drawPermission(item, c);
  if (item.kind === 'thinking') return el('p', {}, item.text);
  if (item.kind === 'picture') return el('div.reply', {}, inProject ? speaker(item) : null, item.files?.length ? el('div.made', {}, item.files.map(f => pic(f.path, f.name))) : el('p.note', {}, item.status === 'running' ? 'Making a picture…' : 'The picture could not be made.'));
  if (item.kind === 'tool') return el('details', {}, el(`summary${item.status === 'failed' || item.status === 'declined' ? '.failed' : ''}`, {}, el('span', {}, item.title + ({ failed: ' (failed)', declined: ' (declined)', stopped: ' (stopped)' }[item.status] || '')), item.detail || item.output || item.pics ? chev() : null), item.pics ? el('div.made', {}, item.pics.map(p => pic(p, p.split(/[\\/]/).pop()))) : null, item.detail ? isEdit(item) ? diffView(item.detail) : el('pre', {}, item.detail) : null, item.output ? el('pre', {}, item.output) : null);
  return el('div');
}
const isEdit = i => i.kind === 'tool' && i.detail && /^(Edited|Wrote|Changed) /.test(i.title);
function todoView(item, label) {
  const done = item.steps.filter(s => s.status === 'done').length; const now = item.steps.find(s => s.status === 'active');
  return el('details.todo', {}, el('summary', {}, icon('list-checks'), el('span', {}, `${label} · ${done} of ${item.steps.length} done${now ? ' · ' + now.text : ''}`), chev()), el('ul', {}, item.steps.map(s => el(`li.${s.status}`, {}, icon({ done: 'circle-check', active: 'circle-dot' }[s.status] || 'circle'), el('span', {}, s.text)))));
}
function drawPermission(item, c) {
  const go = decision => call('settle', item.chatId || S.cur, item.id, { decision });
  const mayYes = can('chats', 'full') && !(item.local && S.far); // changes to the app itself: only at that computer
  if (item.state !== 'open') return el('p.note', {}, `${item.title}: ${{ allow: 'allowed', always: 'allowed for this chat' }[item.answer?.decision] || (item.state === 'expired' ? 'no longer asked' : 'declined')}${item.answer?.by ? ` by the project manager "${item.answer.by.title}" on ${item.answer.by.computer}${item.answer.reason ? `: ${item.answer.reason}` : ''}` : ''}`);
  return el(`div.card.${who(c)}`, {}, S.proj ? speaker(item) : null, el('h3', {}, S.proj ? null : el('i'), item.title), item.reason ? el('p', {}, item.reason) : null, item.detail ? el('pre', {}, item.detail) : null, mayYes ? null : el('p.soft', {}, `This can only be allowed on ${S.far.name}.`),
    !mayYes ? can('chats', 'use') ? el('div.go', {}, el('button.btn', { onclick: () => go('deny') }, 'Decline')) : null : el('div.go', {}, el('button.btn.main', { onclick: () => go('allow') }, 'Allow once'), item.always ? el('button.btn', { onclick: () => go('always') }, 'Allow in this chat') : null, el('button.btn', { onclick: () => go('deny') }, 'Decline')));
}
function drawQuestion(item) {
  if (item.state !== 'open') return el('p.note', {}, item.answer?.answers ? 'You answered: ' + Object.values(item.answer.answers).flat().join(', ') : 'Question not answered');
  if (!can('chats', 'use') || !can('chats', 'full') && !['ask', 'plan'].includes(S.chats.get(item.chatId || S.cur)?.mode)) return el('div.card', {}, S.proj ? speaker(item) : null, ...item.questions.map(q => el('h3', {}, q.question)), el('p.soft', {}, `Waiting for an answer on ${S.far.name}.`));
  const form = el('form.card', { onsubmit: e => { e.preventDefault(); const answers = {}; item.questions.forEach((q, n) => { const own = form.elements[`own${n}`].value.trim(); const picked = [...form.querySelectorAll(`[name=q${n}]:checked`)].map(x => x.value); answers[q.id] = own ? (q.multi ? [...picked, own] : [own]) : picked; }); if (Object.values(answers).some(a => !a.length)) return toast('Answer every question first.'); call('settle', item.chatId || S.cur, item.id, { answers }); } }, S.proj ? speaker(item) : null);
  form.append(...item.questions.map((q, n) => el('fieldset', {}, el('legend', {}, q.question), (q.options || []).map(o => el('label.opt', {}, el('input', { type: q.multi ? 'checkbox' : 'radio', name: `q${n}`, value: o.label }), el('span', {}, o.label, o.description ? el('small', {}, o.description) : null))), el('input', { type: q.secret ? 'password' : 'text', name: `own${n}`, placeholder: q.options?.length ? 'Or write your own answer' : 'Your answer', 'aria-label': 'Your own answer' }))), el('div.go', {}, el('button.btn.main', { type: 'submit' }, 'Answer'), el('button.btn', { type: 'button', onclick: () => call('settle', item.chatId || S.cur, item.id, { dismissed: true }) }, 'Skip')));
  return form;
}
function stepsLabel(g) { const l = g.steps[g.steps.length - 1]; const title = l.kind === 'thinking' ? 'Thinking' : l.title; g.sum.replaceChildren(el('span', {}, g.steps.length > 1 ? `${title}  ·  ${g.steps.length} steps` : title), chev()); }
function place(item, fresh) { // add at the end; neighbouring steps share one folded line
  const n = draw(item); nodes.set(item.id, n); const log = $('log'); const last = [...log.children].filter(x => !x.classList.contains('typing')).at(-1); let put = n;
  if (isStep(item)) {
    let g = last?.group; if (!g) { const sum = el('summary'); const body = el('div'); put = el('details.steps', {}, sum, body); g = put.group = { sum, body, steps: [] }; log.append(put); } else put = null;
    g.steps.push(item); g.body.append(n); n.inGroup = g; stepsLabel(g);
  } else log.append(n);
  if (fresh && put) put.classList.add('fresh');
}
function drawLog() {
  nodes.clear(); const log = $('log'); log.replaceChildren(); const c = S.preview || chat();
  if (!c && !S.proj && !can('chats', 'use')) { log.append(el('div.hello', {}, el('h2', {}, `Chats on ${S.far.name}`), el('p', {}, 'Pick a chat on the left to read along.'))); return; }
  if (!c && !S.proj) { log.append(el('div.hello', {}, el('h2', {}, 'What do you need?'), el('p', {}, 'Start a chat and Uniroof picks Claude or GPT for you, or make a project to keep several chats together.'), el('div.go', {}, el('button.btn.main', { onclick: () => create() }, 'New chat'), el('button.btn', { onclick: newProject }, 'New project')))); return; }
  const skip = Math.max(0, S.items.length - S.shown);
  if (skip) log.append(el('button.fold', { onclick: () => { const s = $('scroll'); const from = s.scrollHeight - s.scrollTop; S.shown += 300; drawLog(); s.scrollTop = s.scrollHeight - from; } }, `Show earlier messages (${skip})`));
  for (const i of S.items.slice(skip)) place(i);
  if (!S.items.length) log.append(S.proj ? projectHello(project()) : el('div.hello', {}, el('h2', {}, c.role === 'manager' ? 'Project manager' : 'What do you need?'), el('p', {}, c.role === 'manager' ? 'Describe the goal. The manager splits it up, hands the parts to other chats and helpers, and reports back here.' : 'The AI and model are picked to fit each message. Type @ to bring in a file or another chat, or / for commands.')));
  typing();
}
function typing() {
  const log = $('log'); log.querySelectorAll('.typing').forEach(x => x.remove()); const c = chat(); drawStrip();
  const line = (p, t) => log.append(el(`div.typing.${p}`, {}, el('i.busy'), el('span.shine', {}, t))); const doing = c => c.choosing ? 'Choosing a model' : `${c.run?.name || NAMES[c.provider] || 'AI'} is working`;
  if (S.proj) { for (const c of everyone(S.proj)) if (c.busy && !c.waiting) line(who(c), `${c.title}: ${doing(c)}`); if (S.finding) line('any', 'Finding the right chat'); return; }
  if (S.preview || !c?.busy || c.waiting) return;
  const last = S.items.at(-1); if (last?.live && last.kind === 'assistant') return;
  line(who(c), doing(c));
}
const atEnd = () => { const s = $('scroll'); return s.scrollHeight - s.scrollTop - s.clientHeight < 80; };
const toEnd = () => { const s = $('scroll'); s.scrollTop = s.scrollHeight; };
function redraw(item) {
  const old = nodes.get(item.id); if (!old) return; const n = draw(item); const [had, has] = [old, n].map(x => x.querySelector(':scope > .acts')); const said = x => x.querySelector('.msg').said;
  if (had && has && [...old.querySelectorAll('.film video')].some(v => v.currentTime) && said(old) === said(n)) return had.replaceWith(has); // a film that was started plays on
  if (old.open) n.open = true; old.replaceWith(n); nodes.set(item.id, n); if (old.inGroup) { const g = n.inGroup = old.inGroup; g.steps[g.steps.findIndex(s => s.id === item.id)] = item; stepsLabel(g); }
}
function upsert(item) {
  const stick = atEnd(); $('log').querySelector('.hello')?.remove(); const n = S.items.findIndex(i => i.id === item.id);
  if (n >= 0 && item.moved && S.items[n].queued) { S.items.splice(n, 1); nodes.get(item.id)?.remove(); nodes.delete(item.id); S.items.push(item); place(item); }
  else if (n < 0) { S.items.push(item); place(item, true); }
  else { S.items[n] = item; redraw(item); }
  typing(); if (stick) toEnd();
}
const dirty = new Set(); // streaming text is redrawn at most once per frame
function delta(id, text) {
  const it = S.items.find(i => i.id === id); if (!it) return; it.text += text;
  if (!dirty.size) requestAnimationFrame(() => { const ids = [...dirty]; dirty.clear(); for (const d of ids) { const x = S.items.find(i => i.id === d); if (x) upsert(x); } });
  dirty.add(id);
}

// --- header and composer ----------------------------------------------------------------------------------------
function drawHead() {
  $('members').hidden = !S.proj; if (!S.proj) $('nolimit').hidden = true; if (S.proj) return drawProjectHead();
  const c = S.preview || chat(); if (!c) { $('head').replaceChildren(); return; }
  const up = S.chats.get(c.parent); const p = S.projects.get(c.projectId);
  $('head').className = who(c); $('head').replaceChildren(...some([up || p ? [el('button.crumb', { onclick: () => up ? open(up.id) : openProject(p.id) }, up ? up.title : p.name), el('span.soft', {}, '/')] : null, el('i'), el('h1', { title: c.title, ondblclick: () => !S.preview && can('chats', 'use') && rename(c) }, c.title), el('span.where', { title: c.cwd }, '\u200e' + (c.cwd || '')), el('span.grow'), S.preview || !can('chats', 'use') ? null : iconBtn('ellipsis', 'Chat options', e => chatMenu(e, c))]));
}
let bar, box, input, chips, quotes, strip;
const bring = (h, link) => el(`button.btn${link ? '' : '.main'}`, { onclick: async e => { const b = [...e.target.parentNode.children]; for (const x of b) x.disabled = true; try { const n = await call('bringIn', h, link, null); S.chats.set(n.id, n); S.tab = 'chats'; S.earlier = null; await open(n.id); } catch { for (const x of b) x.disabled = false; } } }, link ? 'Link the original' : 'Import a copy');
const key = () => S.cur || S.proj;
function drawDock() {
  const c = chat(); const d = $('dock'); strip = bar = input = quotes = null;
  if (S.preview) { const h = S.preview; d.replaceChildren(el('div.card', {}, el('p', {}, `This chat lives in your ${h.provider === 'claude' ? 'Claude' : 'ChatGPT/Codex'} app. Import a copy to leave the original as it is, or link it so both apps continue the same conversation. Avoid running a linked chat in both at the same time.`), el('div.go', {}, bring(h, false), bring(h, true)))); return; }
  if (!can('chats', 'use')) { d.replaceChildren(...(c || S.proj ? [el('p.look', {}, icon('monitor'), `You can look at the chats on ${S.far.name}, not write in them. That is chosen there, under Computers.`)] : [])); return; }
  if (S.proj) return drawProjectDock();
  if (!c) { d.replaceChildren(); return; }
  const draft = S.drafts.get(c.id) || { text: '', files: [], quotes: [] }; S.drafts.set(c.id, draft);
  composer(draft, who(c), 'Message'); drawBar(); drawStrip();
}
function composer(draft, style, label) {
  let had = !!draft.text.trim();
  input = el('textarea', { rows: 1, value: draft.text, placeholder: label, 'aria-label': label, oninput: () => { draft.text = input.value; suggest(); if (had !== !!input.value.trim()) { had = !had; if (S.cur) drawBar(); } }, onkeydown: keys, onpaste: paste });
  quotes = el('div.quotes'); chips = el('div.files'); bar = el('div.bar'); strip = el('div');
  box = el(`div.box.${style}`, { ondragover: e => { e.preventDefault(); box.classList.add('dropping'); }, ondragleave: () => box.classList.remove('dropping'), ondrop: e => { e.preventDefault(); box.classList.remove('dropping'); attach([...e.dataTransfer.files].map(f => ({ path: api.pathFor(f), name: f.name })).filter(f => f.path)); } }, quotes, chips, input, bar);
  $('dock').replaceChildren(el('div.waits', { hidden: true }), strip, box); drawWaits(); drawChips(); drawQuotes(); input.focus();
}
// Above the composer: the current plan while a chat works, and the go-ahead once a plan-only chat has proposed one.
function drawStrip() {
  if (!strip) return; const c = chat(); const from = S.items.findLastIndex(i => i.kind === 'user'); const plan = c?.busy ? S.items.slice(from + 1).findLast(i => i.kind === 'todo') : null; const was = strip.firstChild?.open;
  $('log').querySelectorAll(':scope > .todo[hidden]').forEach(n => { n.hidden = false; }); $('dock').querySelector(':scope > div > .offer')?.remove();
  if (plan) { const n = todoView(plan, 'Plan'); n.classList.add('todo'); n.open = !!was; strip.className = 'plan'; strip.replaceChildren(n); const t = nodes.get(plan.id); if (t) t.hidden = true; return; }
  strip.replaceChildren(); const last = lastFinal();
  if (c && c.mode === 'plan' && !c.busy && last && last.id === S.items.filter(i => i.kind !== 'note').at(-1)?.id && !/\?\s*$/.test(last.text)) strip.append(el('div.offer', {}, el('button.btn.main', { onclick: async () => { const mode = ['edit', 'auto'].includes(S.settings.mode) ? S.settings.mode : 'ask'; await call('update', c.id, { mode }); await call('send', c.id, 'Carry out the plan.', []); toEnd(); } }, 'Carry out the plan')));
}
function drawChips() { const f = S.drafts.get(key()).files; chips.hidden = !f.length; chips.replaceChildren(...f.map((x, n) => el(`span.chip${PICTURE.test(x.path || '') ? '.thumb' : ''}`, { title: x.name }, PICTURE.test(x.path || '') ? el('img', { src: fileUrl(x.path), alt: x.name }) : x.name, el('button', { 'aria-label': `Remove ${x.name}`, onclick: () => { f.splice(n, 1); drawChips(); } }, icon('x'))))); }
function attach(files) { S.drafts.get(key()).files.push(...files); drawChips(); input.focus(); }
async function paste(e) { const imgs = [...e.clipboardData.items].filter(i => i.kind === 'file' && i.type.startsWith('image/')); if (!imgs.length) return; e.preventDefault(); for (const i of imgs) { const f = i.getAsFile(); attach([await call('saveImage', f.type, await f.arrayBuffer())]); } }
const attachBtn = () => iconBtn('plus', 'Attach files', async () => attach(await call('pickFiles')));
const sendBtn = end => el(`button.send${end ? '.end' : ''}`, { onclick: send, title: 'Send (Enter)', 'aria-label': 'Send' }, icon('arrow-up'));
function drawBar() {
  const c = chat(); if (!c || !bar) return; const list = p => (S.models[p] || []).filter(m => m.id !== 'default'); const m = c.model ? list(c.ai).find(x => x.id === c.model) : null; const efforts = m?.efforts || []; box.className = `box ${who(c).replace('.', ' ')}${c.busy && !c.waiting ? ' glow' : ''}`; /* the glow: an AI is working on this chat */
  const set = patch => { const go = () => call('update', c.id, patch); if ('ai' in patch) askModel(c, patch, go); else go(); }; const name = c.model ? m?.name || c.model : isAgent(c.ai) ? NAMES[c.ai] : c.ai ? `Automatic, ${NAMES[c.ai]} only` : 'Automatic';
  const auto = (ai, n, note) => ({ name: n, note, on: !c.model && c.ai === ai, run: () => set({ ai, model: null, effort: null }) });
  const pickModel = e => menu(e.currentTarget, [auto(null, 'Automatic', 'Picks the AI, model and thinking time that fit each message.'), auto('claude', 'Automatic, Claude only'), auto('gpt', 'Automatic, GPT only'),
    ...['claude', 'gpt'].flatMap(p => list(p).length ? [{ head: NAMES[p] }, ...list(p).map(x => ({ name: x.name, note: x.note, on: x === m, run: () => set({ ai: p, model: x.id, effort: x.efforts.includes(c.effort) ? c.effort : null }) }))] : []), ...agentEntries(c, list, set)]);
  const full = contextButton(c);
  bar.replaceChildren(...some([attachBtn(),
    el('button.pick-model', { title: ['Model', ...['claude', 'gpt'].filter(p => many(p) && (!c.ai || c.ai === p)).map(p => `${NAMES[p]} account: ${accName(p, accFor(p, c))}`)].join('\n'), onclick: pickModel }, name),
    efforts.length ? el('button', { title: 'How long it thinks', onclick: e => menu(e.currentTarget, [{ name: 'Default', on: !c.effort, run: () => set({ effort: null }) }, ...efforts.map(x => ({ name: x[0].toUpperCase() + x.slice(1), on: x === c.effort, run: () => set({ effort: x }) }))]) }, 'Thinking: ' + (c.effort || 'default')) : null,
    el(`button.pick-mode${c.mode === 'full' ? '.warn' : ''}`, { title: 'What it may do without asking', onclick: e => menu(e.currentTarget, modeList(c.mode, k => setMode(c, k))) }, MODES[c.mode][0]),
    can('chats', 'full') ? folderButton(c) : null,
    full, c.busy && !input.value.trim() && !S.drafts.get(c.id)?.quotes?.length ? el(`button.send.stop${full ? '' : '.end'}`, { onclick: () => call('stop', c.id), title: 'Stop (Esc)', 'aria-label': 'Stop' }) : sendBtn(!full)]));
}
// Another model has nothing of the conversation ready, so it reads all of it again. That is said before the change, once there is an answer.
function askModel(c, patch, go) {
  const now = c.run; const p = patch.ai || c.provider; const m = patch.model && (S.models[p] || []).find(x => x.id === patch.model); const other = !!c.provider && p !== c.provider; const free = !patch.ai && !patch.model;
  if (!c.provider || !S.items.some(i => i.kind === 'assistant') || (free ? !c.model : !other && (!patch.model || now?.provider === p && now.model === patch.model))) return go();
  const name = m?.name || NAMES[p] || p; const size = c.ctx?.used ? `about ${tokens(c.ctx.used)} tokens` : 'the whole conversation'; const back = c.parked?.[p]?.session;
  const text = free ? `Automatic may pick another model for your next message. That model then has to read this conversation again (${size}), which counts towards your usage.`
    : other ? back ? `${NAMES[p]} goes on from where it left this chat and first has to read that part again, with what was said since. This counts towards your ${NAMES[p]} usage.` : `${NAMES[p]} has not seen this chat. It first reads the latest part of the conversation, up to about 20k tokens: the messages, not the files and command output. This counts towards your ${NAMES[p]} usage.`
    : `${name} has to read this conversation again before it can answer (${size}). ${now?.name || 'The model used so far'} has it ready. Reading it again counts towards your usage.`;
  const d = sheet(el('dialog.card', { id: 'remodel' }, el('h3', {}, free ? 'Change to Automatic?' : `Change to ${name}?`), el('p', {}, text),
    el('div.go', {}, el('button.btn.main', { type: 'button', autofocus: true, onclick: () => d.close() }, now?.name && !free ? `Keep ${now.name}` : 'Keep as it is'), el('button.btn', { type: 'button', onclick: () => { d.close(); go(); } }, 'Change'))));
}
// The context window, as Claude shows it: a ring by the send button; hover for the figures, click for the parts and "Compact now".
const tokens = n => n >= 1e6 ? +(n / 1e6).toFixed(n % 1e6 ? 1 : 0) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n);
const ctxLevel = p => p >= 90 ? '.bad' : p >= 75 ? '.high' : '';
function contextButton(c) {
  if (!c.provider || S.preview) return null; const x = c.ctx; const p = c.context || 0;
  const say = x ? `Context ${p}% full · ${tokens(x.used)} of ${tokens(x.max)} tokens` : 'Context: measured after the first answer';
  return el(`button.full.end${ctxLevel(p)}`, { title: say, 'aria-label': say, onclick: e => menu(e.currentTarget, contextMenu(c)) },
    svg('svg', { viewBox: '0 0 18 18' }, svg('circle', { cx: 9, cy: 9, r: 6.5, class: 'track' }), arc(9, 6.5, 'val', Math.max(p, x ? 1 : 0))), p >= 75 ? el('span', {}, p + '%') : null);
}
function contextMenu(c) {
  const x = c.ctx; const p = c.context || 0; const share = n => Math.min(100, n / x.max * 100) + '%';
  const reserved = x?.parts?.filter(q => q.reserved).reduce((n, q) => n + q.tokens, 0) || 0;
  const body = !x ? el('div.ctx', {}, el('p', {}, 'Measured after the first answer.')) : el('div.ctx', {},
    el('div.big', {}, el('b', {}, p + '%'), el('span', {}, `${tokens(x.used)} of ${tokens(x.max)} tokens`)),
    el('div.meter', { role: 'img', 'aria-label': `${p}% of the context window used` }, el(`i.used${ctxLevel(p)}`, { style: `width:${share(x.used)}` }), reserved ? el('i.kept', { style: `width:${share(reserved)}` }) : null),
    x.parts?.length ? el('dl', {}, ...x.parts.flatMap(q => [el('dt', {}, q.name + (q.reserved ? ' (kept free)' : '')), el('dd', {}, tokens(q.tokens))])) : null,
    el('p', {}, `${NAMES[c.provider]} shortens the conversation by itself when it fills up. Everything stays visible here.`));
  return [{ head: 'Context window' }, { node: body }, { name: 'Compact now', note: 'Shorten it now to free up room.', run: () => call('compact', c.id) }];
}
const modeList = (now, set) => Object.entries(MODES).filter(([k]) => can('chats', 'full') || k === 'ask' || k === 'plan').map(([k, [n, note]]) => ({ name: n, note, on: k === now, run: () => set(k) }));
function setMode(c, k) { call('update', c.id, { mode: k }); if (['ask', 'edit', 'auto'].includes(k)) { S.settings.mode = k; call('setting', 'mode', k); } }
function send() {
  const d = S.drafts.get(key()); const typed = input.value.trim(); if (!typed && !d.files.length && !d.quotes?.some(q => q.note)) { if (d.quotes?.length) toast('Write what you want to know about it.'); return; } const text = withQuotes(d.quotes, typed);
  const own = builtIns().find(b => '/' + b.name === typed); if (own) { clearInput(); return own.run(); }
  S.drafts.set(key(), { text: '', files: [], quotes: [] });
  if (S.proj) sendToProject(text || 'See the attached files.', d.files); else call('send', S.cur, text || 'See the attached files.', d.files).then(toEnd);
  drawDock();
}
function clearInput() { input.value = ''; S.drafts.get(key()).text = ''; input.focus(); }
function retry() { const last = S.items.filter(i => i.kind === 'user').at(-1); if (last) call('send', S.cur, last.text, (last.files || []).map(f => S.far ? { ...f, there: true } : f)); }
function keys(e) {
  if (!$('menu').hidden) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { choose(menuSel + (e.key === 'ArrowDown' ? 1 : -1)); e.preventDefault(); return; }
    if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') { menuItems()[menuSel]?.click(); e.preventDefault(); return; } if (e.key === 'Escape') { hideMenu(); e.stopPropagation(); return; }
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
}

// --- "/" commands and "@" mentions while typing ---------------------------------------------------------------------
function builtIns() {
  const c = chat(); return [
    c?.session && { name: 'compact', note: 'Shorten what the AI rereads each time', run: () => call('compact', c.id) }, c && { name: 'plan', note: 'Propose a plan first and change nothing', run: () => setMode(c, 'plan') },
    ...(can('files', 'read') ? [{ name: 'review', note: 'Check the uncommitted changes for problems', run: () => ask(REVIEW) }, { name: 'changes', note: 'Show what has changed in the folder', run: () => setSide('changes') }, { name: 'files', note: 'Show the folder', run: () => setSide('files') }] : []),
    !S.far && { name: 'browser', note: 'Open the browser pane', run: () => setSide('browser') }, can('chats', 'full') && { name: 'terminal', note: 'Open a terminal in the folder', run: () => toggleTerm(true) }, { name: 'usage', note: 'See what is left of both subscriptions', run: showUsage }, !S.far && { name: 'accounts', note: 'Switch between your sign-ins or add one', run: showUsage }, { name: 'new', note: 'Start a new chat', run: () => create(S.proj || c?.projectId || null) }].filter(Boolean);
}
function replaceTyped(back, text) { const at = input.selectionStart; const start = at - back; input.value = input.value.slice(0, start) + text + input.value.slice(at); input.selectionStart = input.selectionEnd = start + text.length; S.drafts.get(key()).text = input.value; input.focus(); }
let asked = 0;
async function suggest() {
  const turn = ++asked; const typed = input.value.slice(0, input.selectionStart); const cmd = typed.match(/^\/([\w:.-]*)$/); const at = typed.match(/(?:^|\s)@([^@\n"]{0,40})$/); const id = key(); const stale = () => turn !== asked || id !== key() || !input; if (!cmd && !at) return hideMenu();
  if (cmd) {
    const q = cmd[1].toLowerCase(); const show = more => { const own = builtIns().filter(b => b.name.startsWith(q)).map(b => ({ name: '/' + b.name, note: b.note, run: () => { clearInput(); b.run(); } })); const used = new Set(own.map(o => o.name));
      const theirs = more.filter(m => m.name.toLowerCase().includes(q) && !used.has('/' + m.name)).slice(0, 40).map(m => ({ name: '/' + m.name, note: [NAMES[m.ai], m.note].filter(Boolean).join(' · '), run: () => replaceTyped(typed.length, `/${m.name} `) })); const all = [...own, ...(theirs.length && own.length ? [{ head: 'Skills and commands' }] : []), ...theirs]; if (all.length) menu(input, all); else hideMenu(); };
    if (!S.cur || S.commands.has(id)) return show(S.commands.get(id) || []); show([]); const l = await api.call('commands', id).catch(() => []); S.commands.set(id, l); if (!stale()) show(l); return;
  }
  const q = at[1].toLowerCase(); const back = at[1].length + 1;
  const chats = [...S.chats.values()].filter(c => c.id !== S.cur && !c.archived && !c.parent && (!S.proj || c.projectId === S.proj) && c.title.toLowerCase().includes(q)).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 6).map(c => ({ name: c.title, note: NAMES[c.provider] || '', run: () => { if (S.proj) { replaceTyped(back, ''); return setTarget(c.id); } replaceTyped(back, `@"${c.title}" `); } }));
  const show = files => { const all = [...(chats.length ? [{ head: 'Chats' }, ...chats] : []), ...(files.length ? [{ head: 'Files' }, ...files.slice(0, 12).map(f => ({ name: f.split(/[\\/]/).pop(), note: f, run: () => replaceTyped(back, `@${f} `) }))] : [])]; if (all.length) menu(input, all); else hideMenu(); };
  show([]); if (q) { const files = await api.call('findFile', id, q).catch(() => []); if (!stale()) show(files); }
}

// --- opening things ---------------------------------------------------------------------------------------------
async function open(id) {
  S.preview = null; S.proj = null; S.cur = id; S.shown = 150; const items = await call('items', id); if (S.cur !== id) return; S.items = items; if (S.chats.get(id)?.unread) call('update', id, { unread: false });
  api.call('setting', 'last', { chat: id }); show();
  if (S.chats.get(id)?.linked && can('chats', 'use') && await api.call('sync', id).catch(() => false) && S.cur === id) { S.items = await call('items', id); drawLog(); toEnd(); } // written to in the other app meanwhile
}
function show() { const from = S.shownKey; S.shownKey = S.cur || S.proj; drawList(); drawHead(); drawUsage(); drawLog(); drawDock(); drawBoard(); drawPanes(); toEnd(); if (from && from !== S.shownKey) enter($('scroll')); }
// --- motion: short, eased, never in the way; none when the system is set to reduce animations ---
const calm = matchMedia('(prefers-reduced-motion: reduce)'); const GLIDE = 'cubic-bezier(.32, .72, 0, 1)';
function enter(n) { if (!calm.matches) n.animate([{ opacity: 0, translate: '0 8px' }, { opacity: 1, translate: '0 0' }], { duration: 300, easing: GLIDE }); }
// Rows that move slide to their new place, new rows fade in, and a dot that turns "needs you" or "finished" pops once.
function glide(box, key, redraw) {
  const same = !calm.matches && box.dataset.key === key; const before = new Map(); const was = new Map();
  if (same) for (const r of box.querySelectorAll('[data-k]')) { before.set(r.dataset.k, r.getBoundingClientRect().top); was.set(r.dataset.k, r.dataset.s); }
  redraw(); box.dataset.key = key; if (!same) return;
  for (const r of box.querySelectorAll('[data-k]')) {
    const k = r.dataset.k; const y = before.get(k); const top = r.getBoundingClientRect().top;
    if (y === undefined) r.animate([{ opacity: 0, scale: .97 }, { opacity: 1, scale: 1 }], { duration: 280, easing: GLIDE });
    else if (Math.abs(y - top) > 1) r.animate([{ translate: `0 ${y - top}px` }, { translate: '0 0' }], { duration: 420, easing: GLIDE });
    if (y !== undefined && r.dataset.s && r.dataset.s !== was.get(k) && r.dataset.s !== 'work') r.querySelector('i.dot')?.animate([{ scale: .3 }, { scale: 1.35 }, { scale: 1 }], { duration: 460, easing: GLIDE });
  }
}
async function preview(h) {
  S.cur = null; S.proj = null; S.preview = h; S.items = []; S.shown = 150; show(); $('log').replaceChildren(el('p.note', {}, 'Opening…'));
  try { const items = await call('readHistory', h); if (S.preview !== h) return; S.items = items; drawLog(); toEnd(); } catch { if (S.preview === h) $('log').replaceChildren(el('p.note', {}, 'This chat could not be opened.')); }
}
async function create(projectId = null) {
  const empty = [...S.chats.values()].find(c => !c.provider && !c.session && !c.forkFrom && c.projectId === projectId && !c.parent && !c.role && c.title === 'New chat' && !c.busy); if (empty && !(await call('items', empty.id)).length) { S.tab = 'chats'; return open(empty.id); }
  const c = await call('create', { projectId }); S.chats.set(c.id, c); S.tab = 'chats'; await open(c.id);
}

// --- wiring -----------------------------------------------------------------------------------------------------
function event(e) {
  if (e.type === 'chat') {
    const before = S.chats.get(e.chat.id); S.chats.set(e.chat.id, e.chat); drawList(); drawAgents(); drawWaits(); drawLinks(e.chat); const mine = S.proj && (e.chat.projectId === S.proj || before?.projectId === S.proj); if (before?.busy && !e.chat.busy) changed(e.chat.id);
    if (mine) { if (before && before.projectId !== e.chat.projectId) return openProject(S.proj); const s = atEnd(); if (before && before.title !== e.chat.title) for (const i of S.items) if (i.chatId === e.chat.id) redraw(i); drawHead(); drawProjectBar(); typing(); if (s) toEnd(); if (boardShown() && (!before || ['busy', 'waiting', 'title', 'archived'].some(k => before[k] !== e.chat[k]))) drawBoard(); }
    if (e.chat.id === S.cur) { if (serviceOf(before) !== serviceOf(e.chat)) drawUsage(); if (e.chat.unread && document.hasFocus()) call('update', S.cur, { unread: false }); drawHead(); drawBar(); if (['busy', 'waiting', 'choosing', 'mode'].some(k => before?.[k] !== e.chat[k])) { const s = atEnd(); if (before?.busy !== e.chat.busy) for (const i of S.items.filter(i => i.final).slice(-2)) redraw(i); typing(); if (s) toEnd(); } }
  } else if (e.type === 'removed') { S.chats.delete(e.id); S.drafts.delete(e.id); drawAgents(); drawWaits(); if (S.cur === e.id) { S.cur = null; S.items = []; show(); } drawList(); if (S.proj) openProject(S.proj); }
  else if (e.type === 'project') { S.projects.set(e.project.id, e.project); drawList(); if (S.proj === e.project.id) { drawHead(); drawProjectBar(); if (boardShown()) boardChanged(e.project.id); } else if (chat()?.projectId === e.project.id) drawBar(); }
  else if (e.type === 'project-removed') { S.projects.delete(e.id); if (S.proj === e.id) { S.proj = null; S.items = []; show(); } drawList(); }
  else if (e.type === 'item') { if (e.item.kind === 'tool' && !e.item.live) changed(e.chatId); if (e.chatId === S.cur) upsert(e.item); else if (S.proj && S.chats.get(e.chatId)?.projectId === S.proj && inFeed(e.item)) upsert({ ...e.item, chatId: e.chatId }); }
  else if (e.type === 'delta') { if (e.chatId === S.cur) delta(e.itemId, e.text); }
  else if (e.type === 'usage') { const id = e.account || inUse(e.provider); (S.looks[e.provider][id] ||= {}).usage = e.usage; if (id === inUse(e.provider)) S.usage[e.provider] = e.usage; drawUsage(); }
  else if (e.type === 'models') api.call('models', e.provider).then(m => { S.models[e.provider] = m; if (chat()) drawBar(); }).catch(() => {});
  else if (e.type === 'fetching') { S.fetching = e.mb; const x = document.querySelector('#popover .got'); if (x) x.textContent = got(); }
  else if (e.type === 'update') learnUpdate(e);
  else if (e.type === 'computers') learnComputers(e.state);
  else if (e.type === 'team') learnTeam(e.state);
  else if (e.type === 'used') toast(`${e.text}.`);
  else if (e.type === 'agents') { learnAgents(e.list); drawColors(); drawUsage(); if (chat()) drawBar(); }
  else if (e.type === 'accounts') { S.accounts[e.provider] = e.list; refresh(e.provider); if (S.proj) drawHead(); }
  else if (e.type === 'settings') { S.settings[e.key] = e.value; drawColors(); drawUsage(); if (chat()) drawBar(); }
  else if (e.type === 'groups') { S.groups = e.list; drawList(); }
  else if (e.type === 'board') boardChanged(e.id);
  else if (e.type === 'spend') spendChanged(e.project);
  else if (e.type === 'window') windowState(e);
  else if (e.type === 'open') open(e.id);
  else if (e.type === 'quit') askQuit(e.chats);
  else if (e.type === 'crash') askCrash(e);
  else if (e.type === 'lost') askLost(e);
  else paneEvent(e);
}
function farWindow(f) { // this page shows the chats of another computer
  S.far = f; document.title = `${f.name} – Uniroof`; const c = document.body.classList; c.add('far'); c.toggle('look', !can('chats', 'use')); c.toggle('some', !can('chats', 'full'));
  $('sideTop').prepend(el('span.on', { title: `Everything here happens on ${f.name}. What you may do is chosen there.` }, icon('monitor'), el('span', {}, el('b', {}, f.name), el('small', {}, { read: 'Look only', use: 'Always asks there', full: 'Full access' }[f.may.chats]))));
  try { for (const [k, d] of JSON.parse(sessionStorage.getItem('drafts') || '[]')) S.drafts.set(k, d); } catch { /* nothing kept */ } sessionStorage.removeItem('drafts');
}
addEventListener('DOMContentLoaded', async () => {
  document.body.classList.toggle('mac', api.mac); for (const b of document.querySelectorAll('[title*="Ctrl+"]')) b.title = combo(b.title);
  api.onEvent(event); $('newChat').onclick = () => create(); $('newProject').onclick = newProject; $('search').oninput = drawList;
  $('tabChats').onclick = () => { S.tab = 'chats'; drawList(); }; $('tabEarlier').onclick = async () => { S.tab = 'earlier'; drawList(); S.earlier = await call('history'); drawList(); };
  $('scroll').addEventListener('scroll', () => { $('toEnd').hidden = atEnd(); }); $('toEnd').onclick = () => $('scroll').scrollTo({ top: $('scroll').scrollHeight, behavior: 'smooth' });
  $('menu').addEventListener('keydown', e => { const b = menuItems(); const n = b.indexOf(document.activeElement); if (e.key === 'ArrowDown') { b[(n + 1) % b.length].focus(); e.preventDefault(); } if (e.key === 'ArrowUp') { b[(n - 1 + b.length) % b.length].focus(); e.preventDefault(); } });
  addEventListener('pointerdown', e => { if ($('menu').contains(e.target)) { menuSkip = null; return; } menuSkip = !$('menu').hidden && menuFrom?.contains(e.target) && menuFrom.tagName !== 'TEXTAREA' ? menuFrom : null; hideMenu(); }, true);
  addEventListener('focus', () => { if (chat()?.unread) call('update', S.cur, { unread: false }); }); addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => e.preventDefault());
  addEventListener('keydown', e => {
    const k = e.key.toLowerCase(); const inTerm = $('term').contains(e.target); const does = run => { e.preventDefault(); run(); };
    if (held(e) && k === 'j') return does(() => toggleTerm()); if (held(e) && e.shiftKey && k === 'b') return does(toggleSide); if (inTerm) return;
    if (e.key === 'Escape') { if (!$('menu').hidden) { closeMenu(); e.preventDefault(); } else if (popKind) closePopover(); else if (chat()?.busy && can('chats', 'use') && !document.querySelector('dialog[open]')) call('stop', S.cur); }
    else if (held(e) && k === 'b') does(toggleBar); else if (held(e) && k === 'k') does(() => { document.body.classList.contains('noside') && toggleBar(); $('search').focus(); $('search').select(); }); else if (held(e) && k === 'n') does(() => can('chats', 'use') && create(S.proj || chat()?.projectId || null));
  });
  const i = await api.call('init').catch(e => { S.far ||= { name: 'the other computer', may: {} }; askLost({ text: e.message }); throw e; }); if (i.far) farWindow(i.far); S.settings = i.settings; S.home = i.home; S.groups = i.groups; windowState(i.window); for (const c of i.chats) S.chats.set(c.id, c); for (const p of i.projects) S.projects.set(p.id, p); learnAgents(i.agents || []); drawColors(); startPanes(i.settings); if (i.update) learnUpdate(i.update); drawAgents(); drawUsage();
  const l = i.settings.last || {}; if (S.chats.has(l.chat)) open(l.chat); else if (S.projects.has(l.project)) openProject(l.project); else show(); refresh('claude'); refresh('gpt'); if (i.crash) askCrash(i.crash);
});
