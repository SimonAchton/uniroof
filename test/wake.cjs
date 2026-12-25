'use strict';
// The message after an update: once, marked as coming from the app, within the limits, and harmless when the file is odd. node test/wake.cjs
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert'); const { spawnSync } = require('node:child_process'); const { Hub, MAX_PEER } = require('../src/hub.cjs'), { Store } = require('../src/store.cjs'), { wake } = require('../src/wake.cjs'); const sleep = ms => new Promise(r => setTimeout(r, ms));
function open(dir) { const h = new Hub(new Store(dir)); h.turns = []; const p = { status: async () => ({ signedIn: true }), stop: async () => {}, configure() {}, models: async () => [], turn: async (c, j) => { h.turns.push({ id: c.id, text: j.text, mode: c.mode }); h.put(c.id, { kind: 'assistant', text: 'ok' }); } }; h.providers = { claude: p, gpt: p }; h.pc = { goOn: v => { h.on1 = v; } }; return h; }
const file = d => path.join(d, 'after-update.json'); const put = (d, x) => fs.writeFileSync(file(d), typeof x === 'string' ? x : JSON.stringify(x));
if (process.argv[2]) { // ends right after the file was put away (1), or after the first chat got its message (2)
  const h = open(process.argv[2]); const { renameSync } = fs; if (process.argv[3] === '1') fs.renameSync = (a, b) => { renameSync(a, b); if (String(b).endsWith('used.json')) process.kill(process.pid, 'SIGKILL'); }; else { const { arrive } = h; let n = 0; h.arrive = (...a) => { if (n++) process.kill(process.pid, 'SIGKILL'); arrive.apply(h, a); }; }
  wake(process.argv[2], h, h.pc); process.exit(0);
}
(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'uniroof-wake-')); let n = 0; const ok = (w, v) => { assert.ok(v, w); console.log('ok  ', w); n++; };
  const place = name => { const d = path.join(base, name); const h = open(d); const c = ['a', 'b', 'c'].map(t => h.create({ cwd: base, title: t, ai: 'claude', model: 'opus', mode: 'ask' })); h.store.flush(); return { d, h, c }; };
  try {
    let { d, h, c } = place('one'); ok('without the file nothing happens', wake(d, h, h.pc) === 0 && !h.turns.length && h.on1 === undefined && !fs.existsSync(path.join(d, 'after-update.used.json')));
    put(d, '\uFEFF' + JSON.stringify({ chats: [{ id: c[0].id, text: 'Go on.' }, { id: c[0].id, text: 'twice' }, { id: 'nobody', text: 'x' }, { id: c[1].id, text: 7 }, { id: c[2].id, text: 'You too.' }, null], commandsGoOn: true })); const k = wake(d, h, h.pc); await sleep(200);
    ok('each named chat gets its text once; unknown and odd entries are left out', k === 2 && h.turns.length === 2 && h.turns[0].id === c[0].id && h.turns[0].text.endsWith('Go on.') && h.turns[1].id === c[2].id);
    ok('it says that it comes from Uniroof and not from the user', h.turns.every(t => /^\[Message from Uniroof\].*Not from the user/.test(t.text)) && h.items(c[0].id)[0].kind === 'peer' && h.items(c[0].id)[0].fromTitle === 'Uniroof' && !h.items(c[0].id).some(i => i.kind === 'user'));
    ok('the chat keeps its access, and the switch is set', h.turns.every(t => t.mode === 'ask') && h.on1 === true); ok('the file is used up', !fs.existsSync(file(d)) && wake(d, h, h.pc) === 0);
    ({ d, h, c } = place('odd')); for (const x of ['{ not json', '[]', '{"chats":"all"}', 'null', '{"commandsGoOn":"yes"}']) { put(d, x); assert.equal(wake(d, h, h.pc), 0); assert.ok(!fs.existsSync(file(d))); } ok('an unreadable or odd file does nothing and is used up', !h.turns.length && h.on1 === undefined);
    put(d, { chats: [{ id: c[0].id, text: 'x' }] }); const { renameSync } = fs; fs.renameSync = () => { throw new Error('in use (made by the test)'); }; const r = wake(d, h, h.pc); fs.renameSync = renameSync; ok('a file that cannot be put away sends nothing', r === 0 && !h.turns.length);
    h.peerCount = MAX_PEER; wake(d, h, h.pc); await sleep(100); ok('the limit on messages between chats counts here too', !h.turns.length && h.items(c[0].id).at(-1).text.startsWith('Paused'));
    for (const how of ['1', '2']) { ({ d, h, c } = place('killed' + how)); put(d, { chats: c.map(x => ({ id: x.id, text: 'Go on.' })) }); const p = spawnSync(process.execPath, [__filename, d, how]); assert.notEqual(p.status, 0); h = open(d); wake(d, h, h.pc); await sleep(200); const got = c.map(x => h.items(x.id).filter(i => i.kind === 'peer').length); ok(`ended in the middle (${how}): nobody gets it a second time: ${got}`, !h.turns.length && got.join() === (how === '1' ? '0,0,0' : '1,0,0')); }
    console.log(n + ' checks passed');
  } finally { await sleep(300); fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
})().catch(e => { console.error(e); process.exit(1); });
