'use strict';
// When the program of a chat that does nothing is closed, and what happens when something it left running reports back.
// node test/idle.cjs: with a made-up Claude and a made-up clock. node test/idle.cjs real [app folder]: the real Claude in a throwaway folder (needs a sign-in, uses a little of Haiku).
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert'); const { mock } = require('node:test');
const real = process.argv[2] === 'real'; const src = real && process.argv[3] ? path.join(path.resolve(process.argv[3]), 'resources', 'app', 'src') : path.join(__dirname, '..', 'src');
const { Hub, MAX_DEPTH } = require(path.join(src, 'hub.cjs')), { Store } = require(path.join(src, 'store.cjs')), { Claude, REST } = require(path.join(src, 'claude.cjs'));
const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'uniroof-idle-'))); let n = 0; const ok = (what, v) => { assert.ok(v, what); n++; console.log('ok  ', what); };
const said = (h, c) => h.items(c.id).filter(i => i.kind === 'assistant').map(i => i.text); const MIN = 60e3, HOUR = 60 * MIN;
const end = code => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* a program still lets go of it */ } process.exit(code); };

async function made() {
  const tick = async () => { for (let i = 0; i < 30; i++) await new Promise(r => setImmediate(r)); }; mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1e12 });
  const pass = async ms => { while (ms > 0) { const d = Math.min(ms, MIN); mock.timers.tick(d); ms -= d; await tick(); } };
  const all = []; const query = ({ prompt, options }) => { // one made-up program: the test says what it reports
    const q = { got: [], out: [], options, closed: false, modes: [], interrupt: async () => { q.say({ type: 'result', subtype: 'success', result: '', is_error: false }); }, close() { q.closed = true; q.go?.(); }, setPermissionMode: async m => { q.modes.push(m); }, getContextUsage: async () => { throw 0; }, usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET: async () => ({}),
      say(...l) { q.out.push(...l); q.go?.(); }, async *[Symbol.asyncIterator]() { while (!q.closed) { if (q.out.length) yield q.out.shift(); else await new Promise(r => { q.go = r; }); } } };
    (async () => { for await (const m of prompt) q.got.push(m.message.content.at(-1).text); })(); all.push(q); return q;
  };
  const h = new Hub(new Store(path.join(dir, 'data'))); const p = new Claude(h, dir, { id: 'main' }, { exe: 'none', sdk: async () => ({ query, createSdkMcpServer: () => ({}), tool: () => ({}) }) }); p.servers = () => ({}); h.providers = { claude: p }; const ends = []; h.on('turn-end', (c, r) => ends.push(r));
  let k = 0; const text = t => ({ type: 'assistant', parent_tool_use_id: null, message: { id: 'm' + ++k, content: [{ type: 'text', text: t }] } }), result = (t, own) => ({ type: 'result', subtype: 'success', result: t, is_error: false, ...(own ? { origin: { kind: 'task-notification' } } : {}) });
  const work = (...l) => ({ type: 'system', subtype: 'background_tasks_changed', tasks: l.map(x => ({ task_id: x, task_type: 'local_bash', description: 'job ' + x, ...(x === 'amb' ? { ambient: true } : {}) })) }), idle = { type: 'system', subtype: 'session_state_changed', state: 'idle' };
  const chat = async (...l) => { const c = h.create({ cwd: dir, ai: 'claude', model: 'haiku', mode: 'full', title: 'x' }); h.sendUser(c.id, 'go'); await tick(); const q = all.at(-1); q.say(...l, text('WAITING'), result('WAITING')); await tick(); assert.ok(!h.view(c).busy); return [c, q]; };

  { const [, q] = await chat(); await pass(15 * MIN - 1000); ok('without anything left running it stays 15 minutes', !q.closed); await pass(2000); ok('and is closed then', q.closed); }
  { const [, q] = await chat(work('amb')); await pass(16 * MIN); ok('a watcher of the program itself does not count', q.closed); }
  { const [c, q] = await chat(work('a')); await pass(2 * HOUR); ok('something left running keeps it open', !q.closed);
    q.say(work(), text('It is done.')); await tick(); ok('its report starts a turn: the chat works', h.view(c).busy); h.sendUser(c.id, 'and now?'); await tick(); ok('a message in between waits for its end', h.view(c).queued === 1 && q.got.length === 1);
    await pass(20 * MIN); ok('it is not closed while it answers', !q.closed); q.say(result('It is done.', true), idle); await tick(); ok('then the message goes to the same program', q.got[1] === 'and now?' && h.view(c).busy);
    q.say(text('Next.'), result('Next.'), idle); await tick(); ok('both answers are marked as answers', h.items(c.id).filter(i => i.final).map(i => i.text).join() === 'WAITING,It is done.,Next.' && !h.view(c).busy);
    await pass(14 * MIN); ok('15 minutes from the last answer', !q.closed); await pass(2 * MIN); ok('and then it is closed', q.closed); }
  { const [c, q] = await chat(work('a', 'b')); ends.length = 0; q.say(work('b'), text('a is done.'), result('a is done.', true)); await tick(); ok('while more is running, the end of a turn is no news for the user', ends.length === 1 && ends[0].more === true); await pass(HOUR); ok('the second one still counts', !q.closed);
    q.say(work()); await pass(16 * MIN); ok('ended without a word: closed after 15 minutes', q.closed && !h.items(c.id).some(i => i.kind === 'note')); }
  { const [c, q] = await chat(work('a')); for (let i = 0; i < 239; i++) { q.say(text('tick'), result('tick', true)); await pass(MIN); } ok('one that reports every minute keeps it for 4 hours', !q.closed); for (let i = 0; i < 20 && !q.closed; i++) { q.say(text('tick'), result('tick', true)); await pass(MIN); }
    ok('and not longer', q.closed); ok('the chat says what is no longer waited for', /after 4 hours: job a/.test(h.items(c.id).at(-1).text)); }
  { const [, q] = await chat(work('a')); await pass(3 * HOUR); q.say(work('a', 'b')); await pass(3 * HOUR); ok('every one has its own 4 hours', !q.closed); await pass(HOUR + MIN); ok('until the last of them is over', q.closed); }
  { const [c, q] = await chat(work('a')); h.update(c.id, { mode: 'plan' }); await tick(); ok('less access counts at once for what it does by itself', q.modes.join() === 'plan' && !q.closed); const [d, r] = await chat(work('a')); h.update(d.id, { mode: 'ask' }); h.update(d.id, { mode: 'full' }); await tick(); ok('full access waits for the next message', r.modes.join() === 'default'); }
  { const [c, q] = await chat(work('a')); q.say(text('working on it')); await tick(); await h.stop(c.id); await tick(); ok('Stop ends such a turn', !h.view(c).busy && !h.items(c.id).some(i => i.kind === 'error')); q.say(text('again')); await tick(); q.closed = true; q.go(); await tick(); ok('a program that ends in it leaves no chat working', !h.view(c).busy && h.items(c.id).at(-1).kind === 'error'); }
  { const [c, q] = await chat(work('a')); h.sendUser(c.id, 'at the same moment'); await tick(); let done = false; h.once('turn-end', () => { done = true; }); q.say(work(), text('report'), result('report', true)); await tick(); ok('a report answered first is not taken for the answer to a message', !done); q.say(text('yours'), result('yours')); await tick(); ok('the message gets its own', done);
    h.sendUser(c.id, 'folded'); await tick(); q.say(text('both'), result('both', true)); await tick(); assert.ok(h.view(c).busy); q.say(idle); await tick(); ok('one answer to both ends the turn when nothing follows', !h.view(c).busy); }
  { const [c, q] = await chat(work('a')); const s = h.state(c.id); s.last = { depth: MAX_DEPTH, from: { name: 'Desk', ask: true } }; const to = h.create({ cwd: dir, ai: 'claude', model: 'haiku', title: 'other' }); q.say(text('on')); await tick(); ok('such a turn is still for whoever asked last', s.turn.job.from.name === 'Desk'); assert.throws(() => h.sendPeer(c.id, to.id, 'hi'), /Limit reached/); ok('and has the same limit for messages', true); q.say(result('on', true)); await tick();
    s.last.from.over = true; q.say(text('more')); await tick(); ok('when that computer was shut out, it is ended', q.closed); }
  console.log(`ALL PASSED ${n}`);
}

async function live() {
  Object.assign(REST, { idle: 6000, most: 60e3 }); const h = new Hub(new Store(path.join(dir, 'data'))); const p = new Claude(h, dir); h.providers = { claude: p }; const t0 = Date.now(); const until = async (what, v, ms = 60e3) => { while (!v()) { if (Date.now() - t0 > ms) throw new Error('not in time: ' + what + ' ' + JSON.stringify(h.items(c.id).map(i => [i.kind, i.text || i.title]))); await new Promise(r => setTimeout(r, 100)); } };
  const c = h.create({ cwd: dir, ai: 'claude', model: 'haiku', mode: 'full', title: 'x' }); h.sendUser(c.id, 'A test. Load the Monitor tool with ToolSearch (select:Monitor) and watch this command with it: sleep 20; echo KIWI . Then end your turn at once with the word WAITING. When the monitor reports, answer with the word it printed.');
  await until('the first answer', () => said(h, c).length && !h.view(c).busy); const first = Date.now(); ok('it left something running', p.runs.get(c.id)?.work.size === 1);
  await until('the report', () => said(h, c).some(t => /KIWI/.test(t)) && !h.view(c).busy); ok(`it woke the chat ${Math.round((Date.now() - first) / 1000)} s after its answer, with 6 s of idle time`, Date.now() - first > 10e3 && h.items(c.id).findLast(i => i.kind === 'assistant').final);
  await until('the end', () => !p.runs.size, 80e3); ok('and 6 s after that the program is closed', !p.runs.size); console.log(`ALL PASSED ${n}`);
}
(real ? live() : made()).then(() => end(0), e => { console.error('FAILED', e); end(1); });
