'use strict';
// What a project has used: tokens, what they would cost through the API, and which kind of work they went to. A third page beside the messages and the overview; it is
// drawn into the same place (see drawBoard in board.js). The numbers come from src/spend.cjs. Loaded after board.js.
const spends = new Map(); const spendOpen = new Set(); let spendDays = 7, spendSoon = null, spendAgain = null;
const spendShown = () => boardShown() && S.spend && !S.far;
const DAYS = [[1, 'Today'], [7, '7 days'], [0, 'Everything']];
const roundTo = (n, d) => n.toLocaleString([], { maximumFractionDigits: d, minimumFractionDigits: d }); const digits = n => n < 9.95 ? 1 : 0;
const amount = (n, long) => { for (const [size, w, s] of [[1e9, 'billion', 'bn'], [1e6, 'million', 'M'], [1e3, 'thousand', 'k']]) if (n >= size * .9995) return `${roundTo(n / size, size === 1e3 ? 0 : digits(n / size))} ${long ? w : s}`; return String(Math.round(n)); };
const dollars = n => n > 0 && n < .005 ? 'under $0.01' : '$' + roundTo(n, n < 100 ? 2 : 0);
const costOf = x => x.open && !x.cost ? 'price unknown' : dollars(x.cost) + (x.open ? ' + unknown' : ''); const dayName = t => new Date(t).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' });

async function loadSpend(now) {
  const id = S.proj, days = spendDays; clearTimeout(spendAgain); const v = await api.call('spend', id, days, now).catch(e => { toast(e.message); return null; }); if (!v) return; spends.set(`${id} ${days}`, v);
  if (S.proj !== id || !spendShown() || spendDays !== days) return; drawBoard(); if (v.places.some(x => x.earlier.all)) spendAgain = setTimeout(loadSpend, 5000, true); // reading goes on there
}
function spendChanged(id) { if (S.proj !== id || !spendShown()) return; clearTimeout(spendSoon); spendSoon = setTimeout(loadSpend, 400); }
function drawSpend() {
  const p = project(), v = spends.get(`${p.id} ${spendDays}`); const y = $('board').scrollTop, at = document.activeElement?.closest?.('#boardIn') && document.activeElement.dataset.f;
  $('boardIn').replaceChildren(...some([spendTop(p, v), ...(v ? [...v.ais.map(a => spendAi(p, a)), spendPlaces(v), spendMore(p, v)] : [])])); $('board').scrollTop = y; if (at) $('boardIn').querySelector(`[data-f="${CSS.escape(at)}"]`)?.focus({ preventScroll: true });
}
function spendTop(p, v) {
  const seg = el('div.seg', { role: 'radiogroup', 'aria-label': 'Time' }, ...DAYS.map(([n, w]) => el('button', { role: 'radio', 'aria-checked': String(spendDays === n), 'data-f': `d${n}`, onclick: () => { spendDays = n; drawBoard(); loadSpend(); } }, w)));
  const page = (w, name) => el('button.link', { onclick: () => call('pricePage', w), 'data-f': w }, name); const parts = v?.ais.map(a => [NAMES[a.ai], amount(a.total, true)]) || [];
  return el('section.part.spend', { 'aria-label': 'Usage' }, el('header', {}, el('h3', {}, 'Usage of this project'), seg), !v ? el('p.soft', {}, 'Adding up…') : !v.ais.length ? el('p.soft', {}, spendDays === 1 ? 'Nothing used today yet.' : 'Nothing counted yet. It counts by itself from every answer; that uses no tokens.') : null,
    v?.ais.length ? el('div.sums', {}, ...parts.map(([n, t]) => el('div', {}, el('b', {}, t), el('small', {}, `tokens, ${n}`))), el('div', {}, el('b', {}, `about ${dollars(v.cost)}`), el('small', {}, 'at API prices'))) : null,
    v?.ais.length ? el('p.soft', {}, `This is what the same work would cost through the API, not what you pay with a subscription. An estimate, with the prices that ${v.ais.length > 1 ? 'the makers' : 'the maker'} published as of ${dayName(v.prices.date + 'T12:00')} (`, ...v.ais.flatMap((a, i) => [i ? ', ' : '', page(a.ai, a.ai === 'gpt' ? 'OpenAI' : 'Anthropic')]), ').', v.unknown.length ? ` No price is known for ${v.unknown.join(', ')}; it is left out of the cost.` : '') : null);
}
const spendBar = (share, title) => el('span.len', { title }, el('i', { style: `width:${Math.max(share * 100, .6)}%` })); const percent = s => s > 0 && s < .01 ? 'under 1%' : Math.round(s * 100) + '%';
function spendAi(p, a) {
  const most = Math.max(...a.kinds.map(k => k.share), .01); const kind = k => {
    const id = `${a.ai} ${k.id}`; const say = `${k.name}: ${percent(k.share)}, ${amount(k.total, true)} tokens, ${costOf(k)}`; const d = el('details.kind', { open: spendOpen.has(id), ontoggle: e => spendOpen[e.target.open ? 'add' : 'delete'](id) },
      el('summary', { title: say, 'data-f': id }, el('span.what', {}, k.name), spendBar(k.share / most, say), el('span.pc', {}, percent(k.share)), el('span.cost', {}, costOf(k)), chev()),
      el('ul', { 'aria-label': `Chats behind ${k.name}` }, ...k.chats.slice(0, 12).map(c => el('li', {}, c.id ? el('button.link', { onclick: () => open(c.id), title: `Open ${c.title}` }, c.title) : el('span', {}, c.title), c.where ? el('span.tag', {}, c.where) : null, el('span.pc', {}, percent(c.share)), el('span.cost', {}, costOf(c)))), k.chats.length > 12 ? el('li', {}, el('span.soft', {}, `and ${plural(k.chats.length - 12, 'chat')} with less`)) : null)); return d;
  };
  const cells = (name, t, cost, tag = 'td') => el('tr', {}, el('th', { scope: 'row' }, name), ...[t[0], t[1], t[2] + t[3], t[4]].map(n => el(tag, { title: n.toLocaleString() }, amount(n))), el(tag, {}, cost)); const more = `${a.ai} models`;
  return el(`section.part.spend.${a.ai}`, { 'aria-label': NAMES[a.ai] }, el('header', {}, el('h3', {}, el('i'), NAMES[a.ai]), el('span.soft', {}, `${amount(a.total, true)} tokens, ${a.unknown.length && !a.cost ? 'price unknown' : 'about ' + dollars(a.cost)}`)), a.by === 'weight' ? el('p.soft', {}, `There is no price for ${a.unknown.join(', ')}, so the bars compare tokens here, each kind of token by how much it usually counts.`) : null,
    el('div.kinds', {}, ...a.kinds.map(kind)), el('details.kind.models', { open: spendOpen.has(more), ontoggle: e => spendOpen[e.target.open ? 'add' : 'delete'](more) }, el('summary', { 'data-f': more }, el('span.what', {}, 'Tokens and cost by model'), chev()),
      el('div.wide', {}, el('table', {}, el('thead', {}, el('tr', {}, ...['Model', 'Input', 'Read from cache', 'Written to cache', 'Output', 'Cost'].map(h => el('th', { scope: 'col' }, h)))), el('tbody', {}, ...a.models.map(m => cells(m.model + (m.fast ? ' (fast)' : ''), m.t, costOf(m)))), el('tfoot', {}, cells('All', a.t, dollars(a.cost) + (a.unknown.length ? ' + unknown' : '')))))));
}
function spendPlaces(v) {
  if (!v.places.length) return null; const say = x => x.old ? ['Not included: Uniroof there needs an update first', x.at ? `(what was known until ${ago(x.at)} counts)` : ''].join(' ') : x.at ? `Included, as of ${ago(x.at)}${x.online ? '' : '. It is not connected now'}` : x.online ? 'Asking…' : 'Not included yet: it is not connected';
  return part('Computers', 'All of them are added up above. The others send only their totals.', [el('ul.rows', {}, el('li', {}, el('i.point'), el('span', {}, 'This computer')), ...v.places.map(x => el('li', {}, el('i.point'), el('span', {}, x.name, el('small.soft.under', {}, say(x))))))]);
}
const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 2 ? 'just now' : m < 60 ? `${m} minutes ago` : new Date(t).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
function spendMore(p, v) {
  const all = [v.earlier, ...v.places.map(x => x.earlier)].filter(e => e.all || e.running); const size = all.reduce((n, e) => n + (e.all || 0), 0), done = all.reduce((n, e) => n + (e.done || 0), 0); const e = v.earlier;
  return el('section.part', { 'aria-label': 'How it is counted' }, el('header', {}, el('h3', {}, 'How it is counted'), el('button.btn', { onclick: () => kindsBox(p, v), 'data-f': 'kinds' }, 'Kinds of work…')),
    el('p.soft', {}, 'Every step of an AI goes to the first kind of work that fits the tools, files and commands it used, otherwise to the kind of the step before. That is a good guess, not an exact account. A chat can be given a fixed kind in its menu.'),
    el('p.soft', {}, `Counted since ${dayName(v.since)}. `, e.at ? `Older usage was added from the logs on ${dayName(e.at)}.` : 'Older usage can be read from the logs that Claude Code and Codex keep. It runs in the background, uses no tokens and can take several minutes.', e.error ? ` The last try failed: ${e.error}` : ''),
    all.length ? el('div.sum', {}, el('span.gauge', { role: 'progressbar', 'aria-valuenow': String(size ? Math.round(done / size * 100) : 0) }, el('i', { style: `width:${size ? done / size * 100 : 0}%` })), el('p.soft', {}, size ? `Reading, ${amount(done).replace('bn', 'GB').replace('M', 'MB').replace('k', 'KB')} of ${amount(size).replace('bn', 'GB').replace('M', 'MB').replace('k', 'KB')}` : 'Looking for the logs…'), e.running ? el('button.btn', { onclick: () => call('spendStop', p.id).then(() => loadSpend()), 'data-f': 'stop' }, 'Stop') : null)
      : el('div.go', {}, el('button.btn', { onclick: () => call('spendEarlier', p.id).then(() => loadSpend(true)), 'data-f': 'earlier' }, e.at ? 'Read older usage again' : 'Add older usage')));
}
// The kinds of work of a project, in the order in which they are tried.
function kindsBox(p, v) {
  let l = v.kinds.map(k => ({ ...k })); const box = el('div.kindlist'); const split = s => s.split(',').map(x => x.trim()).filter(Boolean); const line = (k, name, key) => el('label', {}, name, el('input', { type: 'text', value: k[key].join(', '), placeholder: 'none', oninput: e => { k[key] = split(e.target.value); } }));
  const draw = open => box.replaceChildren(...l.map((k, i) => el('details', { open: open === k }, el('summary', {}, el('span', {}, k.name || 'New kind'), chev()), el('label', {}, 'Name', el('input', { type: 'text', value: k.name, maxLength: 40, oninput: e => { k.name = e.target.value; e.target.closest('details').querySelector('summary span').textContent = k.name || 'New kind'; } })), line(k, 'Words in commands and files', 'words'), line(k, 'File types', 'types'),
    el('div.go', {}, i ? el('button.btn', { type: 'button', onclick: () => { l.splice(i - 1, 0, ...l.splice(i, 1)); draw(k); } }, 'Try earlier') : null, el('button.btn', { type: 'button', onclick: () => { l.splice(i, 1); draw(); } }, 'Remove'))))); draw();
  const save = list => call('setKinds', p.id, list).then(() => { d.close(); loadSpend(true); }); const d = sheet(el('dialog.card.wide', {}, el('h3', {}, 'Kinds of work'), el('p', {}, 'Tried from top to bottom; the first one that fits counts. Separate words and file types with commas. Changes count from now on. What belonged to a kind you remove shows as "Not assigned".'), box,
    el('button.btn', { type: 'button', onclick: () => { const k = { name: '', words: [], types: [] }; l.unshift(k); draw(k); box.querySelector('input').focus(); } }, 'Add a kind'), el('div.go', {}, el('button.btn.main', { type: 'button', onclick: () => save(l.filter(k => k.name.trim())) }, 'Save'), el('button.btn', { type: 'button', onclick: () => d.close() }, 'Cancel'), v.own ? el('button.btn', { type: 'button', onclick: () => save(null) }, 'Back to the usual kinds') : null)));
}
async function kindMenu(at, c) { const v = await call('spend', c.projectId, 1); const set = k => call('setKind', c.id, k); menu(at, [{ head: 'Kind of work' }, { name: 'By what it does', note: 'Judged step by step', on: !c.kind, run: () => set(null) }, ...v.kinds.map(k => ({ name: k.name, on: c.kind === k.id, run: () => set(k.id) }))]); }
