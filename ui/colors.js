'use strict';
// A colour for each service (Claude, GPT and every other agent), the user's own if one was picked. It is used wherever a service is shown: rings, meters, marks and the working line.
const HUES = { Orange: '#f0641a', Yellow: '#d99a00', Green: '#1f9d55', Teal: '#0f9f95', Blue: '#2f7bff', Indigo: '#5b5bd6', Purple: '#8b5cf6', Pink: '#e0529c', Red: '#e5484d', Graphite: '#85858b' };
const OWN = { gemini: HUES.Blue, copilot: HUES.Graphite, cursor: HUES.Teal, agy: HUES.Indigo }; // agents start out different from each other; any other is purple
const isHex = h => /^#[0-9a-f]{6}$/i.test(h || '');
// One picked colour serves both looks: a little darker on white, a little lighter on black, so it can always be seen.
const shade = h => `light-dark(oklch(from ${h} min(l, .66) c h), oklch(from ${h} max(l, .64) c h))`;
const pickedColor = p => { const h = S.settings.colors?.[p]; return isHex(h) ? h : null; };
const services = () => ['claude', 'gpt', ...S.agents.filter(a => a.on && a.found).map(a => a.id)];
const markOf = p => p === 'claude' || p === 'gpt' ? p : `agent.a-${p}`; // the class names that carry a service's colour and shape
function drawColors() {
  let s = $('colors'); if (!s) document.head.append(s = el('style', { id: 'colors' })); const own = p => pickedColor(p) || OWN[p];
  s.textContent = ['claude', 'gpt'].filter(pickedColor).map(p => `:root { --${p}: ${shade(pickedColor(p))}; }`).concat(S.agents.filter(a => own(a.id)).map(a => `.a-${CSS.escape(a.id)} { --who: ${shade(own(a.id))}; }`)).join('\n');
}
function setColor(p, hex) { const all = { ...S.settings.colors }; if (hex) all[p] = hex; else delete all[p]; S.settings.colors = all; call('setting', 'colors', all); drawColors(); }
function colorMenu(at, p) {
  const now = pickedColor(p); const pickIt = h => { closeMenu(); setColor(p, h); if (popKind === 'usage') showUsage(); };
  const custom = el('input', { type: 'color', value: now || HUES.Orange, 'aria-label': 'Own colour', oninput: e => setColor(p, e.target.value), onchange: () => { if (popKind === 'usage') showUsage(); } });
  menu(at, [{ head: `Colour of ${NAMES[p]}` }, { node: el('div.hues', {}, ...Object.entries(HUES).map(([n, h]) => el('button', { title: n, 'aria-label': n, 'aria-checked': String(now === h), role: 'menuitemradio', style: `--hue:${shade(h)}`, onclick: () => pickIt(h) }))) },
    { node: el('label.huepick', {}, custom, 'Own colour…') }, now ? { name: 'Original colour', run: () => pickIt(null) } : null]);
}
const colorChips = () => el('div.chips', {}, ...services().map(p => el(`button.btn.${markOf(p)}`, { 'aria-haspopup': 'menu', title: `Change the colour of ${NAMES[p]}`, onclick: e => colorMenu(e.currentTarget, p) }, el('i'), NAMES[p])));
