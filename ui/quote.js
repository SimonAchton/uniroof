'use strict';
// Selected text: quote it in the message box, comment on it, or take it to a new chat. Loaded after app.js and panes.js.
const holder = n => n?.nodeType === 1 ? n : n?.parentElement;
let marked1 = null; // the passage being commented on right now; stays coloured while the comment is typed
function selected() {
  const s = getSelection(); if (!s.rangeCount || s.isCollapsed) return null; const text = s.toString().replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim(); if (!text) return null;
  const range = s.getRangeAt(0); const start = holder(s.anchorNode); const home = ['log', 'paneBody'].map($).find(b => b?.contains(start)); if (!home || start.closest('input, textarea, form')) return null;
  if (home.id === 'paneBody') { const f = P.side === 'files' ? P.file.get(owner()) : start.closest('.change')?.querySelector('summary span')?.textContent; return { text, range, from: f ? String(f).replace(/\u200e/g, '') : 'the side pane', item: null }; }
  const id = [...nodes].find(([, n]) => n.contains(range.startContainer))?.[0]; return { text, range, from: null, item: S.items.find(i => i.id === id) || null };
}
const hidePick = () => { if ($('pick').hidden) return; $('pick').hidden = true; marked1 = null; colour(); covering(); };
function showPick(sel, ...kids) {
  const p = $('pick'); p.replaceChildren(...some(kids)); p.hidden = false; const r = sel.range.getBoundingClientRect(); const m = holder(sel.range.commonAncestorContainer).closest('#main, #pane').getBoundingClientRect(); const w = p.offsetWidth, h = p.offsetHeight;
  const up = r.top - h - 8 > m.top + 50; p.style.left = Math.max(m.left + 8, Math.min(r.left + r.width / 2 - w / 2, m.right - w - 8)) + 'px'; p.style.top = (up ? r.top - h - 8 : Math.min(r.bottom + 8, innerHeight - h - 12)) + 'px'; p.style.setProperty('--from', up ? 'bottom' : 'top'); covering();
}
function offer() {
  if (!can('chats', 'use')) return; const sel = selected(); if (!sel) return hidePick(); const b = (name, text, title, run) => el('button', { title, onpointerdown: e => e.preventDefault(), onclick: () => run(sel) }, icon(name), text); const end = S.proj || sel.from ? null : endOf(sel.item);
  showPick(sel, S.preview ? null : b('quote', 'Quote', 'Put this in your message', x => { addQuote(x); hidePick(); }), S.preview ? null : b('message-square-plus', 'Comment', 'Write a comment on this. Collect several, then send them together.', comment),
    b('square-pen', 'New chat', 'Ask about this in a new chat. Only the selected text goes along.', askElsewhere), end ? b('split', 'Branch', 'Ask about this in a copy of this chat. The conversation up to here goes along.', x => branchWith(x, end)) : null);
}
function comment(sel) {
  const add = () => { const note = t.value.trim(); if (!note) return t.focus(); addQuote({ ...sel, note }); hidePick(); };
  const t = el('textarea', { rows: 1, placeholder: 'Your comment', 'aria-label': 'Your comment', onkeydown: e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); add(); } if (e.key === 'Escape') { e.stopPropagation(); hidePick(); input?.focus(); } } });
  marked1 = sel.range.cloneRange(); showPick(sel, el('div.note', {}, t, el('button.btn.main', { onclick: add }, 'Add'))); colour(); t.focus();
}
function addQuote({ text, note, from, range }) {
  const d = S.drafts.get(key()); if (!d) return; (d.quotes ||= []).push({ text: text.length > 8000 ? text.slice(0, 8000) + '\n…' : text, note: note || '', from: from || '', range: range?.cloneRange() }); getSelection().removeAllRanges(); drawQuotes(); if (S.cur) drawBar(); input.focus();
}
function drawQuotes() {
  if (!quotes) return; const l = S.drafts.get(key())?.quotes || []; quotes.hidden = !l.length;
  quotes.replaceChildren(...l.map((q, n) => el('div.quote', {}, el('div', {}, q.from ? el('small', {}, 'From ' + q.from) : null, el('p', { title: q.text }, q.text),
    el('input', { type: 'text', value: q.note, placeholder: 'Add a comment', 'aria-label': 'Comment on this passage', oninput: e => { q.note = e.target.value; }, onkeydown: e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); input.focus(); } } })),
  el('button', { 'aria-label': 'Remove this quote', title: 'Remove', onclick: () => { l.splice(n, 1); drawQuotes(); if (S.cur) drawBar(); input.focus(); } }, icon('x'))))); colour();
}
// Quoted passages stay softly coloured in the conversation until the message is sent.
function colour() { const l = (S.drafts.get(key())?.quotes || []).map(q => q.range).concat(marked1).filter(r => r && !r.collapsed && r.startContainer.isConnected); if (l.length) CSS.highlights.set('quoted', new Highlight(...l)); else CSS.highlights.delete('quoted'); }
// What is sent: each passage as a Markdown quote with its comment below, then the message itself.
const withQuotes = (l, typed) => !l?.length ? typed : [...l.map(q => (q.from ? `From ${q.from}:\n` : '') + q.text.split('\n').map(x => ('> ' + x).trimEnd()).join('\n') + (q.note.trim() ? '\n\n' + q.note.trim() : '')), typed].filter(Boolean).join('\n\n');
function userText(text) { // the same, drawn back as quotes
  if (!/^>/m.test(text || '')) return text; const out = []; let q = [], plain = [];
  const words = () => { const t = plain.join('\n').trim(); plain = []; if (t) out.push(el('div', {}, t)); };
  const quote = () => { if (!q.length) return; const from = /^From .+:$/.test(plain.at(-1) || '') ? plain.pop() : ''; words(); out.push(el('blockquote', {}, from ? el('small', {}, from.slice(0, -1)) : null, q.join('\n').trim())); q = []; };
  for (const l of text.split('\n')) if (l[0] === '>') q.push(l.replace(/^> ?/, '')); else { quote(); plain.push(l); } quote(); words(); return out;
}
// The reply that ends the turn a passage belongs to: a branch goes up to there.
const endOf = item => { const n = S.items.indexOf(item); return n < 0 ? null : S.items.slice(n).find(i => i.kind === 'assistant' && i.final && !i.live) || null; };
async function startWith(c, sel, from) { S.chats.set(c.id, c); S.tab = 'chats'; S.drafts.set(c.id, { text: '', files: [], quotes: [{ text: sel.text, note: '', from }] }); hidePick(); getSelection().removeAllRanges(); await open(c.id); }
async function askElsewhere(sel) {
  const h = S.preview; const src = h || S.chats.get(sel.item?.chatId) || chat(); const c = await call('create', h ? { cwd: h.cwd } : src ? { from: src.id } : { projectId: S.proj });
  await startWith(c, sel, sel.from || (src ? `the chat "${src.title}"` : `the project "${project()?.name}"`));
}
async function branchWith(sel, end) { const h = S.preview; const c = h ? await call('branchEarlier', h, S.items.indexOf(end), end.text) : await call('branch', S.cur, end.id); if (h) S.earlier = null; await startWith(c, sel, ''); }

addEventListener('pointerup', e => { if (!$('pick').contains(e.target) && !e.target.closest?.('#menu, dialog')) setTimeout(offer); });
// A Mac does not report letting go of a letter while Cmd is down, so there letting go of Cmd itself counts.
addEventListener('keyup', e => { if (((e.shiftKey || e.ctrlKey) && /^(Arrow|Home|End|Page|a$)/i.test(e.key) || api.mac && e.key === 'Meta' && !getSelection().isCollapsed) && !$('pick').contains(e.target)) offer(); });
addEventListener('pointerdown', e => { if (!$('pick').contains(e.target)) hidePick(); }, true);
document.addEventListener('selectionchange', () => { if (!marked1 && getSelection().isCollapsed) hidePick(); });
addEventListener('scroll', e => { if (['scroll', 'paneBody'].includes(e.target.id)) hidePick(); }, true); addEventListener('resize', hidePick);
