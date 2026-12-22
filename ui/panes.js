'use strict';
// The terminal below the chat, and the side pane with changes, files and the browser. They follow the open chat or project. Loaded after app.js.
const owner = () => S.cur || S.proj; const P = { side: null, term: false, terms: new Map(), on: new Map(), file: new Map(), wide: 460, high: 250, web: null, seen: new Set() };
const TABS = { changes: 'Changes', files: 'Files', browser: 'Browser' }; const tabs = () => S.far ? { changes: TABS.changes, files: TABS.files } : TABS;
function layout() { // what is open, and how wide
  if (P.side && (!can('files', 'read') || !tabs()[P.side])) P.side = null; const shell = can('chats', 'full'); if (!shell) P.term = false; $('paneToggle').hidden = !can('files', 'read'); $('termToggle').hidden = !shell;
  const has = !!owner(); const side = has && P.side; document.body.classList.toggle('pane', !!side); const w = Math.max(380, Math.min(P.wide, innerWidth - (document.body.classList.contains('noside') ? 0 : 276) - 380));
  document.body.style.setProperty('--paneWide', w + 'px'); document.body.style.setProperty('--paneW', side ? w + 'px' : '0px'); document.body.style.setProperty('--termH', Math.min(P.high, innerHeight - 260) + 'px');
  $('paneButtons').hidden = !has || !can('files', 'read') && !shell; $('paneToggle').ariaPressed = String(!!side); $('termToggle').ariaPressed = String(has && P.term); $('term').hidden = !(has && P.term);
}
function drawPanes() { layout(); drawSide(); drawTerm(); } // after opening another chat or project
function setSide(tab) { P.side = tab; if (tab) P.last = tab; api.call('setting', 'side', { side: P.side, last: P.last, wide: P.wide, high: P.high }); layout(); drawSide(); }
const toggleSide = () => can('files', 'read') && setSide(P.side ? null : tabs()[P.last] ? P.last : 'changes');
function drag(e, vertical, move) { // resizing by the edge
  e.preventDefault(); const c = document.body.classList; c.add('sizing'); if (vertical) c.add('v'); const m = x => { move(x); layout(); }; e.target.setPointerCapture(e.pointerId); e.target.addEventListener('pointermove', m);
  e.target.addEventListener('lostpointercapture', () => { e.target.removeEventListener('pointermove', m); c.remove('sizing', 'v'); api.call('setting', 'side', { side: P.side, last: P.last, wide: P.wide, high: P.high }); }, { once: true });
}

// --- side pane --------------------------------------------------------------------------------------------------
function drawSide() {
  const o = owner(); if (!o || P.side !== 'browser') { P.web = null; tellWeb(null); } if (!o || !P.side) return;
  const body = P.side === 'browser' ? webPane(o) : [el('div.tools', { id: 'paneTools' }), el('div', { id: 'paneBody' })];
  $('pane').replaceChildren(el('div.edge.h', { onpointerdown: e => drag(e, false, x => { P.wide = innerWidth - x.clientX; }) }), el('div.in', {}, el('header.drag', {}, el('div.seg', { role: 'tablist' }, Object.entries(tabs()).map(([k, n]) => el('button', { role: 'tab', 'aria-selected': String(k === P.side), onclick: () => k !== P.side && setSide(k) }, n)))), ...body));
  if (P.side === 'changes') drawChanges(); if (P.side === 'files') drawFiles(); if (P.side === 'browser') placeWeb();
}
function diffView(text) { return el('pre.diff', {}, text.split('\n').map(l => el(`span${l[0] === '+' ? '.add' : l[0] === '-' ? '.del' : l.startsWith('@@') ? '.at' : ''}`, {}, l || ' '))); }
const ask = text => { const pid = S.proj; if (pid) { sendToProject(text, []); return; } call('send', S.cur, text, []).then(toEnd); };
const openDiffs = new Set();
// Each change in a file on its own, to keep or take back. Kept ones fold away; they are only marked here, nothing is written.
const kept = new Set();
function hunksView(o, f) {
  const box = el('div.hunks'); const key = h => o + '\n' + f.path + '\n' + h;
  const bar = (label, h, undo, undoText) => { const k = key(h); const err = el('span.err'); return el('div.hunkbar', {}, el('span', {}, label), err, el('span.grow'),
    kept.has(k) ? el('button.btn', { onclick: () => { kept.delete(k); fill(); } }, 'Review again') : el('button.btn', { title: 'Mark as reviewed and fold it away', onclick: () => { kept.add(k); fill(); } }, 'Keep'),
    kept.has(k) || !can('chats', 'full') ? null : el('button.btn', { onclick: async e => { e.currentTarget.disabled = true; try { await undo(); drawChanges(); } catch (x) { err.textContent = String(x.message || x).replace(/^Error invoking remote method '\w+': (Error: )?/, ''); e.target.disabled = false; } } }, undoText)); };
  const fill = () => {
    if (f.state === 'new' || f.state === 'deleted' || f.binary) {
      const undo = () => f.state === 'new' ? new Promise((ok, no) => { let going; dialogBox(`Move to the ${BIN}?`, `${f.path} is new. It goes to the ${BIN}, where you can get it back.`, null, `Move to ${BIN}`, () => { going = call('undoChange', o, f.path, 'new', null).then(ok, no); }).addEventListener('close', () => setTimeout(() => going || ok(), 0)); }) : call('undoChange', o, f.path, f.state, null);
      return box.replaceChildren(bar(f.state === 'new' ? 'New file' : f.state === 'deleted' ? 'Deleted file' : 'Changed file', '*', undo, f.state === 'new' ? `Move to ${BIN}` : f.state === 'deleted' ? 'Bring back' : 'Undo'), kept.has(key('*')) ? '' : f.binary ? el('p.empty', {}, 'Not a text file.') : diffView(f.diff));
    }
    box.replaceChildren(...f.diff.split(/^(?=@@)/m).filter(Boolean).map(h => { const m = h.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))?/); let at = m ? +m[1] : 0; const nums = []; for (const l of h.split('\n').slice(1)) { if (l[0] === '+' || l[0] === '-') nums.push(at); if (l[0] === '+' || l[0] === ' ') at++; } const from = nums[0] || 1; const to = Math.max(from, nums.at(-1) || 0);
      return el(`div.hunk${kept.has(key(h)) ? '.kept' : ''}`, {}, bar(to > from ? `Lines ${from}–${to}` : `Line ${from}`, h, () => call('undoChange', o, f.path, 'changed', h), 'Undo'), kept.has(key(h)) ? null : diffView(h.replace(/^@@[^\n]*\n/, '').replace(/\n$/, ''))); }));
  };
  fill(); return box;
}
async function drawChanges() {
  const o = owner(); const r = await api.call('changes', o).catch(e => ({ error: e.message, files: [] })); const body = $('paneBody'); const tools = $('paneTools'); if (o !== owner() || P.side !== 'changes' || !body) return; const add = r.files.reduce((n, f) => n + f.add, 0); const del = r.files.reduce((n, f) => n + f.del, 0);
  tools.replaceChildren(...[r.git ? icon('git-branch') : null, el('b', { title: r.branch }, r.git ? r.branch || 'No branch' : 'Changes'), r.files.length ? el('span.change', { style: 'background:none;margin:0 0 0 4px' }, el('em.add', {}, `+${add} `), el('em.del', {}, `−${del}`)) : null, el('span.grow'),
    r.files.length && can('chats', 'use') ? el('button.btn', { onclick: () => ask(REVIEW) }, 'Review') : null, r.files.length && can('chats', 'use') ? el('button.btn', { onclick: () => ask('Commit the current changes with a clear message. Do not push.') }, 'Commit') : null, iconBtn('rotate-cw', 'Refresh', drawChanges)].filter(Boolean));
  const at = body.scrollTop;
  if (r.git) body.replaceChildren(...(r.files.length ? r.files.map(f => { const k = o + f.path; const d = el('details.change', { open: openDiffs.has(k), ontoggle: () => { if (d.open) { openDiffs.add(k); if (!d.children[1]) d.append(hunksView(o, f)); } else openDiffs.delete(k); } }, el('summary', { title: f.path }, chev(), el('span', {}, '\u200e' + f.path), f.state !== 'changed' ? el('em', {}, f.state) : null, f.binary ? null : el('em.add', {}, `+${f.add}`), f.binary ? null : el('em.del', {}, `−${f.del}`))); return d; }) : [el('p.empty', {}, 'Nothing has changed since the last commit.')]), ...(r.more ? [el('p.empty', {}, `And ${r.more} more new files.`)] : []));
  else { const edits = S.items.filter(isEdit); body.replaceChildren(...(r.error ? [el('p.empty', {}, r.error)] : edits.length ? [el('p.empty', {}, 'This folder has no git history, so these are the edits made in this chat.'), ...edits.map(i => el('details.change', {}, el('summary', {}, chev(), el('span', {}, i.title)), diffView(i.detail)))] : [el('p.empty', {}, 'No changes yet. Edits made by this chat are listed here.')])); }
  body.scrollTop = at;
}
let soon; function changed(o) { if (o !== owner() && S.chats.get(o)?.projectId !== S.proj) return; clearTimeout(soon); soon = setTimeout(() => { if (P.side === 'changes') drawChanges(); }, 700); }
const openDirs = new Set();
async function drawFiles() {
  const o = owner(); const f = P.file.get(o); if (f) return viewFile(o, f); let t; const tree = el('div.tree');
  $('paneTools').replaceChildren(el('input', { type: 'search', placeholder: 'Find a file', 'aria-label': 'Find a file', oninput: e => { clearTimeout(t); t = setTimeout(async () => { const q = e.target.value.trim(); if (!q) { tree.replaceChildren(...await level(o, '')); return; } const l = await call('findFile', o, q); tree.replaceChildren(...(l.length ? l.map(p => leaf(o, { path: p, name: p })) : [el('p.empty', {}, 'Nothing found.')])); }, 150); } }), iconBtn('rotate-cw', 'Refresh', drawFiles));
  $('paneBody').replaceChildren(tree); const l = await level(o, ''); tree.replaceChildren(...(l.length ? l : [el('p.empty', {}, 'This folder is empty.')]));
}
const leaf = (o, f) => el('button', { title: f.path, onclick: () => { P.file.set(o, f.path); drawFiles(); } }, icon('file'), el('span.name', {}, f.name));
async function level(o, rel) {
  return (await call('dir', o, rel)).map(f => { if (!f.dir) return leaf(o, f); const k = o + f.path; const kids = el('div'); const fill = async () => { kids.replaceChildren(...(openDirs.has(k) ? await level(o, f.path) : [])); }; const i = icon('folder'); i.classList.add('folder'); const b = el('button', { title: f.path, 'aria-expanded': String(openDirs.has(k)), onclick: () => { if (!openDirs.delete(k)) openDirs.add(k); b.ariaExpanded = String(openDirs.has(k)); fill(); } }, i, el('span.name', {}, f.name)); if (openDirs.has(k)) fill(); const w = document.createDocumentFragment(); w.append(b, kids); return w; });
}
async function viewFile(o, rel) {
  const back = () => { P.file.delete(o); drawFiles(); }; const name = rel.split(/[\\/]/).pop(); const r = await api.call('readFile', o, rel).catch(e => ({ error: e.message })); if (o !== owner() || P.side !== 'files') return;
  $('paneTools').replaceChildren(iconBtn('chevron-left', 'Back to the files', back), el('b', { title: rel }, name), el('span.grow'), ...(/\.html?$/i.test(name) && !S.far ? [iconBtn('globe', 'Open in the browser pane', async () => { await call('webFile', o, rel); setSide('browser'); })] : []), ...(r.path && input ? [iconBtn('at-sign', 'Add to the message', () => S.far ? replaceTyped(0, `@${rel} `) : attach([{ path: r.path, name }]))] : []), ...(S.far ? [] : [iconBtn('folder', 'Show in its folder', () => call('showFile', o, rel)), iconBtn('external-link', 'Open in its own app', () => call('openFile', o, rel))]));
  const v = el('div.view'); if (r.error) v.append(el('p.empty', {}, r.error)); else if (r.image) v.append(el('img', { src: fileUrl(r.path), alt: name })); else if (r.binary) v.append(el('p.empty', {}, 'This kind of file cannot be shown here. Open it in its own app.'));
  else if (/\.(md|markdown)$/i.test(name)) v.append(markdown(r.text)); else { const pre = el('pre', {}, r.text); const lang = name.split('.').pop(); if (r.text.length < 100000 && hljs.getLanguage(lang)) pre.innerHTML = hljs.highlight(r.text, { language: lang }).value; v.append(pre); } if (r.cut) v.append(el('p.empty', {}, 'Only the first part is shown.')); $('paneBody').replaceChildren(v);
}

// --- browser: the page itself is drawn by the main process on top of #web ---------------------------------------
let covered = false;
function webPane(o) {
  const url = el('input', { type: 'text', id: 'webUrl', placeholder: 'Search or enter an address', 'aria-label': 'Address', spellcheck: false, onfocus: e => e.target.select(), onkeydown: e => { if (e.key === 'Enter' && url.value.trim()) { go('url', url.value); url.blur(); } } }); const go = (w, u) => call('webGo', o, w, u).then(s => { webState(o, s); placeWeb(); });
  const web = el('div', { id: 'web' }, el('p', { id: 'webNote' }, 'Open a website, or a local app that a chat is building. Chats can use this page too, and ask before opening a new site.')); new ResizeObserver(placeWeb).observe(web); api.call('webState', o).then(s => { webState(o, s); placeWeb(); }).catch(() => {});
  return [el('div.tools', {}, iconBtn('chevron-left', 'Back', () => go('back'), { id: 'webBack', disabled: true }), iconBtn('chevron-right', 'Forward', () => go('forward'), { id: 'webFwd', disabled: true }), iconBtn('rotate-cw', 'Reload', () => go(P.web?.loading ? 'stop' : 'reload'), { id: 'webLoad' }), url, iconBtn('external-link', 'Open in your own browser', () => go('outside'))), web];
}
function webState(o, s) {
  if (o !== owner() || !$('web')) return; P.web = s; if (document.activeElement !== $('webUrl')) $('webUrl').value = s?.url || ''; $('webBack').disabled = !s?.back; $('webFwd').disabled = !s?.forward; $('webLoad').replaceChildren(icon(s?.loading ? 'x' : 'rotate-cw')); $('webLoad').title = $('webLoad').ariaLabel = s?.loading ? 'Stop' : 'Reload'; if (s?.error) $('webNote').textContent = s.error; 
}
const showing = () => $('web') && P.web && (P.web.url || P.web.loading) && !P.web.error && !covered;
let told = ''; function tellWeb(b) { const k = JSON.stringify([owner(), b]); if (k !== told) { told = k; api.call('webPlace', owner(), b).catch(() => {}); } }
function placeWeb() { const w = $('web'); if (!w) return; const s = showing(); w.classList.toggle('on', !!(P.web?.url && !P.web.error)); const r = w.getBoundingClientRect(); tellWeb(s && r.width > 40 ? { x: r.x, y: r.y + 1, width: r.width, height: r.height - 1 } : null); }
let moving = 0; function follow() { placeWeb(); if (performance.now() < moving) requestAnimationFrame(follow); } // while the pane slides
async function covering() { // menus and dialogs cannot be drawn over the page, so a picture of it stands in while they overlap
  const w = $('web'); if (!w) { covered = false; return; } const r = w.getBoundingClientRect(); const hits = n => { if (n.hidden) return false; const b = n.getBoundingClientRect(); return b.right > r.left && b.left < r.right && b.bottom > r.top && b.top < r.bottom; };
  const want = !!document.querySelector('dialog[open]') || hits($('menu')) || hits($('popover')) || hits($('pick')); if (want === covered) return; covered = want;
  if (want && P.web?.url) { const pic = await api.call('webPicture', owner()).catch(() => null); if (covered && pic) w.style.backgroundImage = `url(${pic})`; } placeWeb(); if (!want) setTimeout(() => { if (!covered) w.style.backgroundImage = ''; }, 200);
}

// --- terminal ---------------------------------------------------------------------------------------------------
const dark = matchMedia('(prefers-color-scheme: dark)'); const colours = () => dark.matches
  ? { background: '#1e1e1e', foreground: '#f5f5f7', cursor: '#f5f5f7', selectionBackground: '#0a84ff66', black: '#3a3a3c', red: '#ff6961', green: '#32d74b', yellow: '#ffd60a', blue: '#409cff', magenta: '#da8fff', cyan: '#70d7ff', white: '#ebebf0', brightBlack: '#98989d' }
  : { background: '#ffffff', foreground: '#1d1d1f', cursor: '#1d1d1f', selectionBackground: '#007aff44', black: '#1d1d1f', red: '#d70015', green: '#1d7d35', yellow: '#8a5a00', blue: '#0040dd', magenta: '#8944ab', cyan: '#00708a', white: '#6a6a6f', brightBlack: '#6a6a6f', brightRed: '#d70015', brightGreen: '#1d7d35', brightYellow: '#8a5a00', brightBlue: '#0040dd', brightMagenta: '#8944ab', brightCyan: '#00708a', brightWhite: '#1d1d1f' };
dark.addEventListener('change', () => { for (const t of P.terms.values()) t.x.options.theme = colours(); });
function screen(id) {
  let t = P.terms.get(id); if (t) return t; const x = new Terminal({ fontFamily: '"SF Mono", "Cascadia Mono", Consolas, monospace', fontSize: 12.5, lineHeight: 1.2, theme: colours(), cursorBlink: true, scrollback: 5000 }); const fit = new FitAddon.FitAddon(); x.loadAddon(fit); const box = el('div'); t = { x, fit, box, held: [] }; P.terms.set(id, t);
  x.onData(d => api.call('termWrite', id, d).catch(() => {})); x.onResize(s => api.call('termSize', id, s.cols, s.rows).catch(() => {}));
  x.attachCustomKeyEventHandler(e => { if (e.type !== 'keydown' || !held(e)) return true; const k = e.key.toLowerCase(); if (api.mac) return !(k === 'j' || (k === 'b' && e.shiftKey)); if (k === 'c' && x.hasSelection()) { navigator.clipboard.writeText(x.getSelection()); x.clearSelection(); return false; } return !(k === 'v' || k === 'j' || (k === 'b' && e.shiftKey)); });
  api.call('termReplay', id).then(s => { x.write(s); t.held = null; }); return t;
}
async function toggleTerm(on = !P.term) { if (!can('chats', 'full')) return; P.term = on; layout(); await drawTerm(); if (!on) input?.focus(); }
let opening = false;
async function drawTerm(fresh) {
  const o = owner(); if (!o || !P.term) return; let l = await call('terms', o); if (o !== owner()) return;
  if ((!l.length || fresh) && !opening) { opening = true; try { const t = await call('termOpen', o, 80, 20); P.on.set(o, t.id); l = await call('terms', o); } finally { opening = false; } if (o !== owner() || !P.term) return; }
  const cur = l.some(t => t.id === P.on.get(o)) ? P.on.get(o) : l.at(-1)?.id; P.on.set(o, cur); if (!cur) return; const t = screen(cur); const first = !t.box.firstChild; const screens = el('div', { id: 'screens' }, t.box);
  $('term').replaceChildren(el('div.edge.v', { onpointerdown: e => drag(e, true, x => { P.high = Math.max(120, innerHeight - x.clientY); }) }), el('div.tabs', {}, l.map(x => el(`div.tab${x.id === cur ? '.on' : ''}`, {}, el('button', { onclick: () => { P.on.set(o, x.id); drawTerm(); } }, x.name), el('button.x', { 'aria-label': `Close ${x.name}`, title: 'Close', onclick: () => call('termClose', x.id) }, icon('x')))), iconBtn('plus', 'New terminal', () => drawTerm(true)), el('span.grow'), iconBtn('x', combo('Hide the terminal (Ctrl+J)'), () => toggleTerm(false))), screens);
  if (first) t.x.open(t.box); const fit = () => { if (t.box.isConnected && t.box.clientHeight > 30) t.fit.fit(); }; new ResizeObserver(fit).observe(screens); fit(); t.x.focus();
}
function paneEvent(e) {
  if (e.type === 'term') { const t = P.terms.get(e.id); if (t && !t.held) t.x.write(e.data); } // before the replay arrives, its text already includes this
  else if (e.type === 'term-end') { P.terms.get(e.id)?.x.dispose(); P.terms.delete(e.id); if (e.owner === owner() && P.term) call('terms', e.owner).then(l => l.length ? drawTerm() : toggleTerm(false)); }
  else if (e.type === 'browser') { if (e.owner === owner() && P.side === 'browser') { webState(e.owner, e.state); placeWeb(); } }
  else if (e.type === 'browser-used' && e.owner === owner() && P.side !== 'browser') setSide('browser');
}
function toggleBar() { const off = document.body.classList.toggle('noside'); api.call('setting', 'noside', off); layout(); }
function startPanes(s) { const x = s.side || {}; P.side = x.side || null; P.last = x.last; P.wide = x.wide || P.wide; P.high = x.high || P.high; document.body.classList.toggle('noside', !!s.noside); }
for (const [id, i] of [['newChat', 'square-pen'], ['newProject', 'folder-plus'], ['sideToggle', 'panel-left'], ['termToggle', 'square-terminal'], ['paneToggle', 'panel-right'], ['toEnd', 'arrow-down']]) $(id).append(icon(i)); $('find').prepend(icon('search'));
$('termToggle').onclick = () => toggleTerm(); $('paneToggle').onclick = toggleSide; $('sideToggle').onclick = toggleBar; addEventListener('resize', () => { layout(); placeWeb(); }); document.body.addEventListener('transitionrun', e => { if (e.target === document.body) { moving = performance.now() + 600; follow(); } }); addEventListener('focus', () => changed(owner()));
