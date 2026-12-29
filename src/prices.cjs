'use strict';
// What tokens cost through the API of their makers, in US dollars per million. Taken from the official price pages on DATE; nothing here is guessed: a model that is
// not in the list has no price. To update: read the pages again, change the numbers and the date.
const DATE = '2026-12-29', PAGES = { claude: 'https://platform.claude.com/docs/en/about-claude/pricing', gpt: 'https://developers.openai.com/api/docs/pricing' };
// input, read from cache, written to cache (short: 5 minutes at Claude, 30 at GPT), written (long: 1 hour, 12 at GPT), output
const C = (i, read, out) => [i, read, i * 1.25, i * 2, out]; const G = C; const N = (i, read, out) => [i, read, null, null, out]; // N: the page names no price for writing
const LIST = {
  'claude-fable-5-2': { p: C(8, .2, 40), fast: C(16, .4, 80) }, 'claude-mythos-5-2': { p: C(8, .2, 40) }, 'claude-fable-5-1': { p: C(10, .25, 50) }, 'claude-mythos-5-1': { p: C(10, .25, 50) }, 'claude-fable-5': { p: C(10, 1, 50) }, 'claude-mythos-5': { p: C(10, 1, 50) },
  'claude-opus-5-6': { p: C(4, .2, 20), fast: C(8, .4, 40) }, 'claude-opus-5-5': { p: C(4, .2, 20), fast: C(8, .4, 40) }, 'claude-opus-5': { p: C(5, .5, 25), fast: C(10, 1, 50) }, 'claude-opus-4-8': { p: C(5, .5, 25) }, 'claude-opus-4-7': { p: C(5, .5, 25) }, 'claude-opus-4-6': { p: C(5, .5, 25) }, 'claude-opus-4-5': { p: C(5, .5, 25) }, 'claude-opus-4-1': { p: C(15, 1.5, 75) }, 'claude-opus-4': { p: C(15, 1.5, 75) },
  'claude-sonnet-5-6': { p: C(2, .1, 10) }, 'claude-sonnet-5-5': { p: C(2, .1, 10) }, 'claude-sonnet-5': { p: C(2, .2, 10) }, 'claude-sonnet-4-6': { p: C(3, .3, 15) }, 'claude-sonnet-4-5': { p: C(3, .3, 15) }, 'claude-sonnet-4': { p: C(3, .3, 15) },
  'claude-haiku-5-5': { p: C(.1, .01, .5), over: 1, long: C(.5, .05, 2.5) }, 'claude-haiku-4-5': { p: C(1, .1, 5) }, // over: from which size of a request the second price holds, see band()
  'gpt-6.3-astra': { p: G(8, .4, 40), over: 2, long: G(16, .8, 60) }, 'gpt-6.2-astra': { p: G(8, .4, 40), over: 2, long: G(16, .8, 60) }, 'gpt-6-astra': { p: G(10, 1, 50), over: 2, long: G(20, 2, 75) },
  'gpt-6.2-sol': { p: G(2, .1, 10), over: 2, long: G(4, .2, 15) }, 'gpt-6.1-sol': { p: G(2, .1, 10), over: 2, long: G(4, .2, 15) }, 'gpt-6-sol': { p: G(2, .2, 10), over: 2, long: G(4, .4, 15) }, 'gpt-6.1-terra': { p: G(1, .05, 5), over: 2, long: G(2, .1, 7.5) }, 'gpt-6-luna': { p: G(.1, .01, .5), over: 2, long: G(.2, .02, .75) },
  'gpt-5.6-sol': { p: G(5, .5, 30), over: 2, long: G(10, 1, 45) }, 'gpt-5.6-terra': { p: G(2, .2, 12), over: 2, long: G(4, .4, 18) }, 'gpt-5.6-luna': { p: G(.2, .02, 1.2), over: 2, long: G(.4, .04, 1.8) },
  'gpt-5.5': { p: N(5, .5, 30), over: 2, long: N(10, 1, 45) }, 'gpt-5.4': { p: N(2.5, .25, 15), over: 2, long: N(5, .5, 22.5) }, 'gpt-5.4-mini': { p: N(.75, .075, 4.5) }, 'gpt-5.4-nano': { p: N(.2, .02, 1.25) }, 'gpt-5.3-codex': { p: N(1.75, .175, 14) }, 'gpt-5.2': { p: N(1.75, .175, 14) }, 'gpt-5.1': { p: N(1.25, .125, 10) },
};
const model = m => String(m || '').toLowerCase().replace(/\[.*\]$/, '').replace(/-\d{8}$/, '').replace(/-latest$/, '') || 'unknown';
const band = size => size > 272000 ? 2 : size > 100000 ? 1 : 0; // the whole request, what came from the cache included
// t: [input, read, short, long, output]. Returns dollars, or null when the price is not known.
function cost(m, t, { b = 0, f = 0, us = 0 } = {}) { const x = LIST[model(m)]; if (!x || f && !x.fast) return null; const p = f ? x.fast : x.over && b >= x.over ? x.long : x.p; if (t.some((n, i) => n && p[i] === null)) return null; return t.reduce((s, n, i) => s + n * p[i], 0) / 1e6 * (us ? 1.1 : 1); }
module.exports = { DATE, PAGES, LIST, model, band, cost };
