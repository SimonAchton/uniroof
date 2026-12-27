'use strict';
// What Claude chats have left running and would lose when Uniroof closes. It works from outside, whatever version runs, and only reads. swap.ps1 finds what runs:
// a command keeps its file <temp>/claude/<folder>/<conversation>/tasks/<task>.output open; a Monitor has no file, but a program that began when it was started. The conversation says what each one is.
const fs = require('node:fs'); const path = require('node:path'); const { find } = require('../src/transcript.cjs');
const TAIL = 40 * 1048576, RECENT = 3 * 3600000, NEAR = 10000; const short = s => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
// The lines of the end of a file that have one of the words in them. Most lines are long and have none, so they are looked through as bytes.
function* linesWith(file, words) {
  const h = fs.openSync(file, 'r'); try {
    let at = Math.max(0, fs.fstatSync(h).size - TAIL), rest = Buffer.alloc(0); const part = Buffer.allocUnsafe(8 << 20);
    for (let n; (n = fs.readSync(h, part, 0, part.length, at)); at += n) {
      const b = Buffer.concat([rest, part.subarray(0, n)]); let from = 0; for (let to; (to = b.indexOf(10, from)) >= 0; from = to + 1) { const l = b.subarray(from, to); if (words.some(w => l.includes(w))) yield l.toString('utf8'); } rest = Buffer.from(b.subarray(from));
    }
    if (rest.length) yield rest.toString('utf8');
  } finally { fs.closeSync(h); }
}
// held: [{ task, at }], the open files of one conversation, at: when each was made. began: when the programs began that Claude runs now. -> [{ kind, what }]
//   waits: it runs, and the chat hears when it ends. vain: the chat still waits for a Monitor, but no program of it runs any more
//   left: the command itself has ended, but a program it started goes on. works: the chat is in the middle of it, so Uniroof does not close yet
function look(file, held, began) {
  const files = [file], uses = new Map(), told = new Map(), monitors = new Map(); const more = path.join(file.slice(0, -6), 'subagents'); try { files.push(...fs.readdirSync(more).filter(f => f.endsWith('.jsonl')).map(f => path.join(more, f))); } catch { /* it had no helpers */ }
  for (const f of files) {
    if (f !== file && fs.statSync(f).mtimeMs < Date.now() - RECENT) continue;
    for (const line of linesWith(f, ['<task-id>', 'Monitor', 'TaskStop', ...(held.length ? ['"tool_use"', '"tool_result"'] : [])])) {
      if (line.includes('<task-id>')) for (const g of line.matchAll(/<task-id>(\w+)<\/task-id>(?:(?!<task-id>).)*?<status>/g)) monitors.delete(g[1]); // it has ended, and the chat was told
      if (!line.includes('"tool_use"') && !line.includes('"tool_result"')) continue; let m; try { m = JSON.parse(line); } catch { continue; } const at = Date.parse(m.timestamp) || 0;
      for (const b of Array.isArray(m.message?.content) ? m.message.content : []) {
        if (b.type === 'tool_use') { uses.set(b.id, { name: b.name, at, what: short(b.input?.description || b.input?.command) || b.name }); if (b.name === 'TaskStop') monitors.delete(b.input?.task_id || b.input?.shell_id); }
        else if (b.type === 'tool_result' && uses.has(b.tool_use_id)) { const u = uses.get(b.tool_use_id); u.ended = at || u.at; const s = JSON.stringify(b.content ?? ''); for (const h of held) if (s.includes(h.task) && !told.has(h.task)) told.set(h.task, u); const g = u.name === 'Monitor' && /Monitor started \(task (\w+)/.exec(s); if (g) monitors.set(g[1], u); }
      }
    }
  }
  const commands = [...uses.values()].filter(u => /^(Bash|PowerShell)$/.test(u.name)).sort((a, b) => b.at - a.at);
  return [...[...monitors].filter(([task, u]) => u.ended > Date.now() - RECENT && !held.some(h => h.task === task)).map(([, u]) => ({ kind: began.some(t => Math.abs(t - u.ended) < NEAR) ? 'waits' : 'vain', what: u.what })), ...held.map(h => {
    const u = told.get(h.task); if (u) return { kind: 'waits', what: u.what };
    // Not told: the command it belongs to is known by its time. The file can be some seconds older than the line about the command
    const l = commands.filter(u => u.at <= h.at + 15000); const now = l.find(u => !u.ended && u.at > h.at - 3600000); return { kind: now ? 'works' : 'left', what: (now || l.find(u => u.ended >= h.at - 5000) || l[0])?.what || 'a command' };
  })];
}
// rows: "<conversation> <task> <when, in ms>" for an open file, "- - <when>" for a program. -> { made, chats: [{ id, title, waits, text }], inVain: the same, leftRunning: [{ id, title, programs }], working: [{ id, title }] }; the file can be used as after-update.json as it is
function waiting(data, projects, rows) {
  const by = new Map(), began = []; for (const l of rows) { const [s, task, at] = l.trim().split(' '); if (s === '-') began.push(Number(at)); else if (at) by.set(s, [...by.get(s) || [], { task, at: Number(at) }]); }
  const out = { made: new Date().toISOString(), chats: [], inVain: [], leftRunning: [], working: [] };
  for (const c of JSON.parse(fs.readFileSync(path.join(data, 'chats.json'), 'utf8')).chats) {
    const file = c.session && find(projects, c.session), mine = by.get(c.session) || []; if (!file || !mine.length && fs.statSync(file).mtimeMs < Date.now() - RECENT) continue;
    let l; try { l = look(file, mine, began); } catch { l = mine.map(() => ({ kind: 'waits', what: 'something that could not be read' })); } // rather one too many than one forgotten
    const of = k => l.filter(x => x.kind === k).map(x => x.what), who = { id: c.id, title: c.title }; const row = (w, how) => ({ ...who, waits: w, text: `${how}\n${w.map(x => '- ' + x).join('\n')}\nLook how far it got, start again what is still needed, and go on with your work.` });
    if (of('waits').length) out.chats.push(row(of('waits'), 'Uniroof was closed for an update and runs again. What you had left running ended with it, and you will not hear from it any more:'));
    if (of('vain').length) out.inVain.push(row(of('vain'), 'You may still be waiting for something that has ended without a word to you:'));
    if (of('left').length) out.leftRunning.push({ ...who, programs: of('left') }); if (of('works').length) out.working.push(who);
  }
  return out;
}
const lines = o => [...o.chats.map(c => `would be lost: "${short(c.title)}" (${c.id}) waits for: ${c.waits.join('; ')}`), ...o.inVain.map(c => `in vain already: "${short(c.title)}" (${c.id}) may still wait for: ${c.waits.join('; ')}`), ...o.leftRunning.map(c => `may end too: "${short(c.title)}" (${c.id}) started, without waiting for it: ${c.programs.join('; ')}`), ...o.working.map(c => `works now: "${short(c.title)}" (${c.id}); Uniroof closes only when it has finished`)];
// Puts the chats into after-update.json, which the next start of Uniroof reads. What stands there already stays, a text of its own for a chat too.
function wake(data, list) {
  const file = path.join(data, 'after-update.json'); let x = {}; try { x = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const there = Array.isArray(x.chats) ? x.chats : []; const more = list.chats.filter(c => !there.some(t => t.id === c.id)).map(({ id, text }) => ({ id, text })); if (!more.length) return 0;
  fs.writeFileSync(file + '.new', JSON.stringify({ ...x, chats: [...there, ...more] }, null, 1)); fs.renameSync(file + '.new', file); return more.length;
}
module.exports = { look, waiting, lines, wake };
